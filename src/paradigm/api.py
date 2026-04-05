#!/usr/bin/env python3
"""Headless REST client for Paradigm C2 server.

No UI/print calls — designed for programmatic access, scripting,
and as the backend for the Electron desktop app.
"""

import time
from threading import Thread, RLock, Event
from typing import Callable

import requests

from paradigm.server.stagers import STAGER_TYPES, LISTENER_STAGERS


class ParadigmAPI:
    """Headless client for a remote Paradigm server."""

    def __init__(self, server_url: str, *, token: str | None = None, connect_timeout: float = 3):
        self.server_url = server_url.rstrip("/")
        self._token = token
        self._timeout = connect_timeout

        self._lock = RLock()
        self._stop_event = Event()
        self._event_callbacks: list[Callable[[str, dict], None]] = []

        # Cached state (updated by polling threads)
        self.agents: list[dict] = []
        self.listeners: list[dict] = []
        self.jobs: dict[str, dict] = {}

        # Internal snapshots for diff-based event detection
        self._prev_agent_ids: set[str] = set()
        self._prev_agent_status: dict[str, str] = {}
        self._prev_listener_ids: set[str] = set()

        # Verify server is reachable
        try:
            r = requests.get(f"{self.server_url}/status", headers=self._headers(), timeout=self._timeout)
            if r.status_code == 401:
                raise ConnectionError("authentication required")
            if r.status_code != 200:
                raise ConnectionError(f"server returned {r.status_code}: {r.text}")
        except requests.ConnectionError as e:
            raise ConnectionError(f"cannot reach {self.server_url}: {e}") from e

        self._polling_started = False
        self._poll_threads = []

    def _headers(self) -> dict[str, str]:
        """Return auth headers if token is set."""
        if self._token:
            return {"Authorization": f"Bearer {self._token}"}
        return {}

    @staticmethod
    def login(server_url: str, username: str, password: str, *, connect_timeout: float = 3) -> "ParadigmAPI":
        """Authenticate and return a connected ParadigmAPI instance."""
        url = server_url.rstrip("/")
        r = requests.post(
            f"{url}/auth/login",
            json={"username": username, "password": password},
            timeout=connect_timeout,
        )
        if r.status_code == 401:
            raise ConnectionError("invalid credentials")
        r.raise_for_status()
        data = r.json()
        return ParadigmAPI(server_url, token=data["token"], connect_timeout=connect_timeout)

    # ── Event system ──────────────────────────────────────────────────

    def on_event(self, callback: Callable[[str, dict], None]):
        """Register a callback for events: agent_new, agent_removed, agent_killed, job_done, listener_new, listener_removed."""
        with self._lock:
            self._event_callbacks.append(callback)

    def _emit(self, event: str, data: dict):
        with self._lock:
            callbacks = list(self._event_callbacks)
        for cb in callbacks:
            try:
                cb(event, data)
            except Exception:
                pass

    # ── Polling ───────────────────────────────────────────────────────

    def start_polling(self):
        """Start background polling threads for agents, listeners, and jobs."""
        if self._polling_started:
            return
        self._polling_started = True
        self._stop_event.clear()
        self._poll_threads = [
            Thread(target=self._poll_agents, daemon=True),
            Thread(target=self._poll_listeners, daemon=True),
            Thread(target=self._poll_jobs, daemon=True),
        ]
        for t in self._poll_threads:
            t.start()

    def stop_polling(self):
        """Signal polling threads to stop and wait for them to finish."""
        self._stop_event.set()
        for t in self._poll_threads:
            t.join(timeout=5)
        self._poll_threads = []
        self._polling_started = False

    def _poll_agents(self):
        while not self._stop_event.is_set():
            try:
                r = requests.get(f"{self.server_url}/agents", headers=self._headers(), timeout=self._timeout)
                if r.status_code == 200:
                    new_agents = r.json()
                    new_ids = {a["id"] for a in new_agents}

                    with self._lock:
                        old_ids = self._prev_agent_ids

                        for aid in new_ids - old_ids:
                            agent = next(a for a in new_agents if a["id"] == aid)
                            self._emit("agent_new", agent)

                        for aid in old_ids - new_ids:
                            self._emit("agent_removed", {"id": aid})

                        # Detect status transitions (e.g. alive → killed)
                        new_status = {a["id"]: a.get("status", "") for a in new_agents}
                        for aid in new_ids & old_ids:
                            old_st = self._prev_agent_status.get(aid, "")
                            new_st = new_status.get(aid, "")
                            if old_st != new_st and new_st == "killed":
                                agent = next(a for a in new_agents if a["id"] == aid)
                                self._emit("agent_killed", agent)

                        self.agents = new_agents
                        self._prev_agent_ids = new_ids
                        self._prev_agent_status = new_status
            except Exception:
                pass
            self._stop_event.wait(1)

    def _poll_listeners(self):
        while not self._stop_event.is_set():
            try:
                r = requests.get(f"{self.server_url}/listeners", headers=self._headers(), timeout=self._timeout)
                if r.status_code == 200:
                    new_listeners = r.json()
                    new_ids = {l["id"] for l in new_listeners}

                    with self._lock:
                        old_ids = self._prev_listener_ids

                        for lid in new_ids - old_ids:
                            lsnr = next(l for l in new_listeners if l["id"] == lid)
                            self._emit("listener_new", lsnr)

                        for lid in old_ids - new_ids:
                            self._emit("listener_removed", {"id": lid})

                        self.listeners = new_listeners
                        self._prev_listener_ids = new_ids
            except Exception:
                pass
            self._stop_event.wait(3)

    def _poll_jobs(self):
        while not self._stop_event.is_set():
            pending = [jid for jid, job in list(self.jobs.items())
                       if job.get("status") not in ("completed", "failed", "cancelled")]
            for jid in pending:
                try:
                    r = requests.get(f"{self.server_url}/jobs/{jid}", headers=self._headers(), timeout=self._timeout)
                    if r.status_code != 200:
                        continue
                    job = r.json()
                    self.jobs[jid] = job
                    if job["status"] == "cancelled":
                        self._emit("job_cancelled", job)
                    elif job["status"] in ("completed", "failed"):
                        self._emit("job_done", job)
                except Exception:
                    pass
            self._stop_event.wait(2)

    # ── Core actions (HTTP calls, return data or raise) ───────────────

    def get_agents(self) -> list[dict]:
        """Fetch agents from server (direct HTTP, not from cache)."""
        r = requests.get(f"{self.server_url}/agents", headers=self._headers(), timeout=self._timeout)
        r.raise_for_status()
        return r.json()

    def enqueue(self, agent_id: str, cmd: str) -> dict:
        """Enqueue a job for an agent. Returns job dict."""
        r = requests.post(
            f"{self.server_url}/jobs",
            json={"agent_id": agent_id, "op": cmd},
            headers=self._headers(),
            timeout=self._timeout,
        )
        r.raise_for_status()
        job = r.json()
        self.jobs[job["id"]] = job
        return job

    def get_job(self, job_id: str) -> dict:
        """Fetch a single job's status/result."""
        r = requests.get(f"{self.server_url}/jobs/{job_id}", headers=self._headers(), timeout=self._timeout)
        r.raise_for_status()
        job = r.json()
        self.jobs[job_id] = job
        return job

    def cancel_job(self, job_id: str) -> dict:
        """Cancel a pending job. Returns status dict."""
        r = requests.delete(f"{self.server_url}/jobs/{job_id}", headers=self._headers(), timeout=self._timeout)
        r.raise_for_status()
        return r.json()

    def delete_agent(self, agent_id: str) -> dict:
        """Delete an agent by UUID."""
        r = requests.delete(f"{self.server_url}/agents/{agent_id}", headers=self._headers(), timeout=self._timeout)
        r.raise_for_status()
        return r.json()

    def get_status(self) -> dict:
        """Fetch queue summary."""
        r = requests.get(f"{self.server_url}/status", headers=self._headers(), timeout=self._timeout)
        r.raise_for_status()
        return r.json()

    def get_listeners(self) -> list[dict]:
        """Fetch listeners from server (direct HTTP)."""
        r = requests.get(f"{self.server_url}/listeners", headers=self._headers(), timeout=self._timeout)
        r.raise_for_status()
        return r.json()

    def create_listener(self, payload: dict) -> dict:
        """Create and start a new listener. Returns listener info dict."""
        r = requests.post(
            f"{self.server_url}/listeners",
            json=payload,
            headers=self._headers(),
            timeout=5,
        )
        r.raise_for_status()
        return r.json()

    def delete_listener(self, listener_id: str) -> dict:
        """Stop and remove a listener by UUID."""
        r = requests.delete(
            f"{self.server_url}/listeners/{listener_id}",
            headers=self._headers(),
            timeout=5,
        )
        r.raise_for_status()
        return r.json()

    # ── Resolution helpers ────────────────────────────────────────────

    def resolve_agent(self, token: str) -> str | None:
        """Resolve a numeric index or UUID prefix to a full agent UUID.

        Uses the cached agent list. Returns None if no match.
        """
        if token.isdigit():
            idx = int(token)
            if 1 <= idx <= len(self.agents):
                return self.agents[idx - 1]["id"]
            # Fall through to UUID prefix match (e.g. "81215220" is all digits
            # but could be a UUID prefix)

        # UUID prefix match
        for agent in self.agents:
            if agent["id"] == token or agent["id"].startswith(token):
                return agent["id"]
        return None

    def resolve_listener(self, token: str) -> str | None:
        """Resolve a numeric index or UUID prefix to a full listener UUID.

        Uses the cached listener list. Returns None if no match.
        """
        if token.isdigit():
            idx = int(token)
            if 1 <= idx <= len(self.listeners):
                return self.listeners[idx - 1]["id"]

        for lsnr in self.listeners:
            if lsnr["id"] == token or lsnr["id"].startswith(token):
                return lsnr["id"]
        return None

    # ── Stager generation ─────────────────────────────────────────────

    def get_stager_info(self, listener_id: str) -> dict | None:
        """Build stager info from a listener's cached data.

        Returns dict with keys: listener, url, tls_prefix, download_cradle,
        invoke_webrequest, encoded_command, start_process, wmi_create, schtasks.
        Returns None if listener not found or type has no stagers.
        """
        info = None
        for lsnr in self.listeners:
            if lsnr["id"] == listener_id:
                info = lsnr
                break
        if not info:
            # Try fetching fresh
            listeners = self.get_listeners()
            for lsnr in listeners:
                if lsnr["id"] == listener_id:
                    info = lsnr
                    break
        if not info:
            return None

        listener_type = info.get("type", "http")
        stager_names = LISTENER_STAGERS.get(listener_type)
        if not stager_names:
            return None
        stager_entry = STAGER_TYPES.get(stager_names[0])
        if not stager_entry:
            return None
        compute_fn = stager_entry["compute_oneliners"]
        return compute_fn(info)

    def get_stager_cmd(self, listener_id: str) -> str | None:
        """Return a ready-to-run PowerShell encoded command string.

        Returns: powershell -ep bypass -w hidden -enc BASE64...
        Returns None if listener not found.
        """
        info = self.get_stager_info(listener_id)
        if not info:
            return None
        return info["encoded_command"]

    # ── Automation / convenience methods ──────────────────────────────

    def wait_for_agent(self, timeout: float = 30) -> dict:
        """Block until a new agent appears. Polls directly via HTTP.

        Returns the new agent dict. Raises TimeoutError if none appears.
        """
        initial_ids = {a["id"] for a in self.get_agents()}
        deadline = time.monotonic() + timeout

        while time.monotonic() < deadline:
            current = self.get_agents()
            current_ids = {a["id"] for a in current}
            new_ids = current_ids - initial_ids
            if new_ids:
                new_id = next(iter(new_ids))
                return next(a for a in current if a["id"] == new_id)
            time.sleep(0.5)

        raise TimeoutError(f"no new agent appeared within {timeout}s")

    def wait_for_job(self, job_id: str, timeout: float = 30) -> dict:
        """Block until a job reaches completed/failed status.

        Returns the final job+result dict. Raises TimeoutError if still pending.
        """
        deadline = time.monotonic() + timeout

        while time.monotonic() < deadline:
            job = self.get_job(job_id)
            if job.get("status") in ("completed", "failed", "cancelled"):
                return job
            time.sleep(0.5)

        raise TimeoutError(f"job {job_id} still pending after {timeout}s")

    def exec(self, agent_id: str, cmd: str, timeout: float = 30) -> dict:
        """Convenience: enqueue + wait_for_job. Returns job+result dict."""
        job = self.enqueue(agent_id, cmd)
        return self.wait_for_job(job["id"], timeout=timeout)
