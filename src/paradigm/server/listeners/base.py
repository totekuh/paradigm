#!/usr/bin/env python3
"""BaseListener — abstract base for all listener transports.

Holds shared lifecycle logic (register, checkin, job dispatch, results).
Subclasses implement transport-specific start/stop/serving and route wiring.
"""

import base64
import os
import threading
from abc import ABC, abstractmethod
from uuid import uuid4

from termcolor import colored

from paradigm.utils import now


class BaseListener(ABC):
    """Abstract base for all listener transports.

    Holds shared state references and lifecycle methods (register, checkin,
    job dispatch, result collection).  Subclasses implement transport-specific
    start/stop/serving and route wiring.
    """

    def __init__(self,
                 listener_id: str,
                 name: str,
                 listener_type: str,
                 storage_dir: str,
                 agents: dict,
                 jobs: dict,
                 queue,
                 results: dict,
                 socketio=None,
                 db=None,
                 job_lock=None):
        self.id = listener_id
        self.name = name
        self.listener_type = listener_type
        self.storage_dir = storage_dir
        self.socketio = socketio
        self.db = db
        self.job_lock = job_lock if job_lock is not None else threading.Lock()

        # Shared state references (same dicts as ParadigmServer)
        self.agents = agents
        self.jobs = jobs
        self.queue = queue
        self.results = results

    # --- lifecycle methods (transport-agnostic) ---

    def handle_register(self, data: dict, remote_addr: str) -> dict:
        """Process an agent registration request. Returns ``{"id": uuid}``."""
        hostname = data.get("hostname", "unknown")
        username = data.get("username", "unknown")
        domain = data.get("domain", "")
        pid = data.get("pid", "unknown")
        arch = data.get("arch", "unknown")
        proc = data.get("proc", "unknown")
        os_type = data.get("os", "windows")
        sleep = data.get("sleep", 2)

        agent_id = str(uuid4())
        self.agents[agent_id] = {
            "id": agent_id,
            "hostname": hostname,
            "username": username,
            "domain": domain,
            "pid": pid,
            "arch": arch,
            "proc": proc,
            "os": os_type,
            "sleep": sleep,
            "ip": remote_addr,
            "first_seen": now(),
            "last_seen": now(),
            "cwd": "",
            "status": "alive",
            "listener_id": self.id,
        }
        print(colored("[AGENT]", "cyan"),
              f"Registered {agent_id} ({username}@{hostname}, pid={pid})"
              f" from {remote_addr}"
              f" via listener {self.name}")

        if self.socketio:
            self.socketio.emit("agent_new", self.agents[agent_id])

        return {"id": agent_id}

    def handle_checkin(self, data: dict) -> dict:
        """Process an agent checkin. Returns status dict or re-register action."""
        agent_id = data.get("id")

        if not agent_id or agent_id not in self.agents:
            return {"action": "re-register"}

        self.agents[agent_id].update({
            "hostname": data.get("hostname", self.agents[agent_id].get("hostname")),
            "username": data.get("username", self.agents[agent_id].get("username")),
            "domain": data.get("domain", self.agents[agent_id].get("domain", "")),
            "pid": data.get("pid", self.agents[agent_id].get("pid")),
            "cwd": data.get("cwd", self.agents[agent_id].get("cwd")),
            "arch": data.get("arch", self.agents[agent_id].get("arch")),
            "proc": data.get("proc", self.agents[agent_id].get("proc")),
            "os": data.get("os", self.agents[agent_id].get("os", "windows")),
            "sleep": data.get("sleep", self.agents[agent_id].get("sleep")),
            "last_seen": now(),
        })
        # Reset to alive on checkin, unless already killed (operator intent is sticky)
        if self.agents[agent_id].get("status") != "killed":
            self.agents[agent_id]["status"] = "alive"

        if self.socketio:
            self.socketio.emit("agent_checkin", self.agents[agent_id])

        return {"status": "ok"}

    def handle_inwards(self, agent_id: str):
        """Dispatch next job for *agent_id*. Returns job dict or ``None`` (no work)."""
        if not agent_id or agent_id not in self.agents:
            return {"action": "re-register"}

        dispatched_job = None
        with self.job_lock:
            rotations = 0
            while self.queue:
                jid = self.queue[0]
                job = self.jobs.get(jid)
                if not job:
                    self.queue.popleft()
                    rotations = 0
                    continue

                if job.get("agent_id") and job["agent_id"] != agent_id:
                    self.queue.rotate(-1)
                    rotations += 1
                    if rotations >= len(self.queue):
                        break
                    continue

                if job["status"] == "pending":
                    job["status"] = "dispatched"
                    job["dispatched_at"] = now()
                    self.queue.popleft()
                    dispatched_job = job
                    break
                elif job["status"] in ("completed", "failed", "cancelled"):
                    self.queue.popleft()
                    continue
                else:
                    break

        if dispatched_job:
            if self.db:
                self.db.save_job(dispatched_job)
            op_preview = dispatched_job["op"][:80].replace("\n", "\\n")
            print(colored("[DISPATCH]", "cyan"),
                  f'{dispatched_job["id"][:8]}… → {agent_id[:8]}… op="{op_preview}"')
            return {
                "id": dispatched_job["id"],
                "op": dispatched_job["op"],
            }

        return None  # no work

    def handle_outwards(self, data: dict):
        """Process a job result. Returns ``"ok"`` or error dict."""
        jid = data.get("id")

        if not jid:
            print(colored("[WARN]", "yellow"),
                  f"/outwards missing job id — keys={list(data.keys())}", flush=True)
            return {"error": "missing job id", "code": 400}

        job = self.jobs.get(jid)
        if not job:
            print(colored("[WARN]", "yellow"),
                  f"/outwards unknown job id {jid[:8]}…", flush=True)
            return {"error": "unknown job id", "code": 400}

        agent_id = job.get("agent_id")

        ok = bool(data.get("ok"))
        out = str(data.get("result", ""))
        cwd = str(data.get("cwd", ""))

        self._touch_agent(agent_id, cwd)

        with self.job_lock:
            if job["status"] == "cancelled":
                return "ok"
            job["status"] = "completed" if ok else "failed"
            job["completed_at"] = now()
        self.results[jid] = {
            "ok": ok,
            "result": out,
            "cwd": cwd,
            "agent_id": agent_id,
        }
        if self.db:
            self.db.save_job(job)
            self.db.save_result(jid, ok, out, cwd)

        if self.queue and self.queue[0] == jid:
            self.queue.popleft()

        # Mark agent as killed when __kill__ completes successfully
        if ok and job.get("op") == "__kill__" and agent_id in self.agents:
            self.agents[agent_id]["status"] = "killed"
            if self.socketio:
                self.socketio.emit("agent_checkin", self.agents[agent_id])

        if ok:
            print(colored("[OK]", "green"), out)
        else:
            print(colored("[ERR]", "red"), out)

        if self.socketio:
            self.socketio.emit("job_done", {**job, **self.results[jid]})

        return "ok"

    def handle_upload(self, data: dict):
        """Process a file upload. Returns status dict or error dict."""
        fname = data.get("filename")
        b64 = data.get("content")

        if not fname or not b64:
            return {"error": "missing filename or content", "code": 400}
        if not self.storage_dir:
            return {"error": "server not configured with storage_dir", "code": 500}
        try:
            raw = base64.b64decode(b64)
        except Exception as e:
            return {"error": f"invalid base64: {e}", "code": 400}

        safe_name = os.path.basename(fname)
        path = os.path.join(self.storage_dir, safe_name)

        try:
            with open(path, "wb") as f:
                f.write(raw)
        except Exception as e:
            return {"error": f"write failed: {e}", "code": 500}

        print(colored("[UPLOAD]", "magenta"),
              f"saved {safe_name} ({len(raw)} bytes) -> {path}")

        return {"status": "ok", "filename": safe_name, "bytes": len(raw)}

    def _touch_agent(self, agent_id: str, cwd: str):
        if agent_id in self.agents:
            self.agents[agent_id]["last_seen"] = now()
            self.agents[agent_id]["cwd"] = cwd

    # --- persistence helpers ---

    def to_persist_dict(self) -> dict:
        """Minimal dict for ``listeners.json``. Subclasses extend."""
        return {
            "id": self.id,
            "name": self.name,
            "type": self.listener_type,
        }

    @classmethod
    @abstractmethod
    def from_persist_dict(cls, cfg: dict, *, storage_dir: str, agents: dict,
                          jobs: dict, queue, results: dict,
                          socketio=None, db=None,
                          job_lock=None) -> "BaseListener":
        """Reconstruct a listener from a ``to_persist_dict()`` config."""

    @classmethod
    @abstractmethod
    def from_request(cls, data: dict, listener_id: str, *,
                     storage_dir: str, agents: dict, jobs: dict,
                     queue, results: dict, socketio=None,
                     db=None, job_lock=None) -> "BaseListener":
        """Create a listener from an API request payload.

        Subclasses validate their own required fields and raise
        ``ValueError`` with a human-readable message on bad input.
        """

    # --- abstract interface ---

    @abstractmethod
    def start(self):
        """Start the listener transport."""

    @abstractmethod
    def stop(self):
        """Stop the listener transport."""

    @abstractmethod
    def is_alive(self) -> bool:
        """Return whether the listener transport is running."""

    @abstractmethod
    def to_dict(self) -> dict:
        """Full dict for API responses."""
