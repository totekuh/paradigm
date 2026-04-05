"""Tests for Listener agent-facing routes."""
import base64
import os

import pytest


# ── Registration ────────────────────────────────────────────────────

def test_register_returns_uuid(listener_client):
    r = listener_client.post("/register", json={"hostname": "WIN10", "username": "admin", "pid": 1234})
    assert r.status_code == 200
    data = r.get_json()
    assert "id" in data
    assert len(data["id"]) == 36  # UUID format


def test_register_minimal(listener_client):
    """Registration with no body still succeeds (defaults to 'unknown')."""
    r = listener_client.post("/register", json={})
    assert r.status_code == 200
    assert "id" in r.get_json()


def test_register_stores_arch_and_proc(listener_client, server):
    """Registration with arch and proc stores them in the agent dict."""
    r = listener_client.post("/register", json={
        "hostname": "WIN10", "username": "admin", "pid": 1234,
        "arch": "x64", "proc": "powershell",
    })
    aid = r.get_json()["id"]
    assert server.agents[aid]["arch"] == "x64"
    assert server.agents[aid]["proc"] == "powershell"


def test_register_defaults_arch_and_proc(listener_client, server):
    """Registration without arch/proc defaults to 'unknown'."""
    r = listener_client.post("/register", json={"hostname": "H", "username": "U", "pid": 1})
    aid = r.get_json()["id"]
    assert server.agents[aid]["arch"] == "unknown"
    assert server.agents[aid]["proc"] == "unknown"


# ── Checkin ─────────────────────────────────────────────────────────

def test_checkin_known_agent(listener_client):
    aid = listener_client.post("/register", json={"hostname": "H", "username": "U", "pid": 1}).get_json()["id"]
    r = listener_client.post("/checkin", json={"id": aid, "cwd": "C:\\Users"})
    assert r.status_code == 200
    assert r.get_json()["status"] == "ok"


def test_checkin_unknown_agent(listener_client):
    r = listener_client.post("/checkin", json={"id": "nonexistent"})
    assert r.status_code == 200
    assert r.get_json()["action"] == "re-register"


# ── Inwards (job polling) ──────────────────────────────────────────

def test_inwards_no_jobs(listener_client):
    aid = listener_client.post("/register", json={"hostname": "H", "username": "U", "pid": 1}).get_json()["id"]
    r = listener_client.get(f"/inwards?id={aid}")
    assert r.status_code == 204


def test_inwards_dispatches_job(listener_client, server):
    aid = listener_client.post("/register", json={"hostname": "H", "username": "U", "pid": 1}).get_json()["id"]
    server.enqueue("whoami", aid)
    r = listener_client.get(f"/inwards?id={aid}")
    assert r.status_code == 200
    data = r.get_json()
    assert data["op"] == "whoami"


def test_inwards_unknown_agent(listener_client):
    r = listener_client.get("/inwards?id=fake")
    assert r.status_code == 200
    assert r.get_json()["action"] == "re-register"


def test_inwards_no_infinite_loop(listener_client, server):
    """Regression: jobs for other agents must not cause infinite rotation."""
    aid_a = listener_client.post("/register", json={"hostname": "A", "username": "a", "pid": 1}).get_json()["id"]
    aid_b = listener_client.post("/register", json={"hostname": "B", "username": "b", "pid": 2}).get_json()["id"]

    # Queue jobs only for agent B
    server.enqueue("cmd1", aid_b)
    server.enqueue("cmd2", aid_b)

    # Agent A polls — should return 204, NOT hang
    r = listener_client.get(f"/inwards?id={aid_a}")
    assert r.status_code == 204


def test_inwards_skips_stale_jobs(listener_client, server):
    """Jobs with missing records are popped from the queue."""
    aid = listener_client.post("/register", json={"hostname": "H", "username": "U", "pid": 1}).get_json()["id"]
    # Inject a stale job ID directly
    server.queue.append("stale-id-no-record")
    server.enqueue("real_cmd", aid)

    r = listener_client.get(f"/inwards?id={aid}")
    assert r.status_code == 200
    assert r.get_json()["op"] == "real_cmd"


# ── Outwards (job result) ──────────────────────────────────────────

def test_outwards_success(listener_client, server):
    aid = listener_client.post("/register", json={"hostname": "H", "username": "U", "pid": 1}).get_json()["id"]
    jid = server.enqueue("whoami", aid)
    # dispatch the job first
    listener_client.get(f"/inwards?id={aid}")

    r = listener_client.post("/outwards", json={"id": jid, "ok": True, "result": "admin", "cwd": "C:\\"})
    assert r.status_code == 200
    assert server.jobs[jid]["status"] == "completed"
    assert server.results[jid]["result"] == "admin"


def test_outwards_failure(listener_client, server):
    aid = listener_client.post("/register", json={"hostname": "H", "username": "U", "pid": 1}).get_json()["id"]
    jid = server.enqueue("badcmd", aid)
    listener_client.get(f"/inwards?id={aid}")

    r = listener_client.post("/outwards", json={"id": jid, "ok": False, "result": "not found"})
    assert r.status_code == 200
    assert server.jobs[jid]["status"] == "failed"


def test_outwards_discards_cancelled_job(listener_client, server):
    """Results for cancelled jobs are silently discarded (Bug S5)."""
    aid = listener_client.post("/register", json={"hostname": "H", "username": "U", "pid": 1}).get_json()["id"]
    jid = server.enqueue("long-cmd", aid)
    # Dispatch the job
    listener_client.get(f"/inwards?id={aid}")
    assert server.jobs[jid]["status"] == "dispatched"

    # Cancel the job directly on the server
    server.jobs[jid]["status"] = "cancelled"

    # Agent posts result for the cancelled job
    r = listener_client.post("/outwards", json={"id": jid, "ok": True, "result": "late result", "cwd": "C:\\"})
    assert r.status_code == 200

    # Job should remain cancelled, no result stored
    assert server.jobs[jid]["status"] == "cancelled"
    assert jid not in server.results


def test_outwards_returns_json(listener_client, server):
    """/outwards returns JSON {"status": "ok"} on success (Bug S10)."""
    aid = listener_client.post("/register", json={"hostname": "H", "username": "U", "pid": 1}).get_json()["id"]
    jid = server.enqueue("whoami", aid)
    listener_client.get(f"/inwards?id={aid}")

    r = listener_client.post("/outwards", json={"id": jid, "ok": True, "result": "admin", "cwd": "C:\\"})
    assert r.status_code == 200
    assert r.content_type == "application/json"
    assert r.get_json() == {"status": "ok"}


def test_outwards_missing_id(listener_client):
    r = listener_client.post("/outwards", json={})
    assert r.status_code == 400


def test_outwards_unknown_id(listener_client):
    r = listener_client.post("/outwards", json={"id": "nonexistent"})
    assert r.status_code == 400


# ── Upload ──────────────────────────────────────────────────────────

def test_upload_success(listener_client, listener):
    content = base64.b64encode(b"hello world").decode()
    r = listener_client.post("/upload", json={"filename": "test.txt", "content": content})
    assert r.status_code == 200
    data = r.get_json()
    assert data["filename"] == "test.txt"
    assert data["bytes"] == 11
    # verify file on disk
    path = os.path.join(listener.storage_dir, "test.txt")
    assert os.path.exists(path)
    os.remove(path)


def test_upload_missing_fields(listener_client):
    r = listener_client.post("/upload", json={"filename": "x"})
    assert r.status_code == 400


def test_upload_path_traversal(listener_client, listener):
    """os.path.basename prevents writing outside storage dir."""
    content = base64.b64encode(b"pwned").decode()
    r = listener_client.post("/upload", json={"filename": "../../etc/passwd", "content": content})
    assert r.status_code == 200
    assert r.get_json()["filename"] == "passwd"
    path = os.path.join(listener.storage_dir, "passwd")
    if os.path.exists(path):
        os.remove(path)


# ── Agent script ────────────────────────────────────────────────────

def test_agent_ps1(listener_client):
    r = listener_client.get("/agent.ps1")
    assert r.status_code == 200
    assert "Register-Agent" in r.data.decode()
    assert "10.0.0.1" in r.data.decode()


# ── Full lifecycle ──────────────────────────────────────────────────

def test_full_lifecycle(listener_client, server):
    """Register → enqueue → poll → post result → verify."""
    # 1. register
    aid = listener_client.post("/register", json={"hostname": "WIN10", "username": "admin", "pid": 42}).get_json()["id"]

    # 2. enqueue
    jid = server.enqueue("whoami", aid)

    # 3. poll
    r = listener_client.get(f"/inwards?id={aid}")
    assert r.status_code == 200
    job = r.get_json()
    assert job["op"] == "whoami"

    # 4. post result
    r = listener_client.post("/outwards", json={"id": jid, "ok": True, "result": "admin\\user", "cwd": "C:\\"})
    assert r.status_code == 200

    # 5. verify via shared state
    assert server.jobs[jid]["status"] == "completed"
    assert server.results[jid]["result"] == "admin\\user"


# ── Shared state verification ──────────────────────────────────────

def test_listener_shares_agents_with_server(listener_client, server):
    """Agents registered via listener are visible in server.agents."""
    aid = listener_client.post("/register", json={"hostname": "SHARED", "username": "test", "pid": 99}).get_json()["id"]
    assert aid in server.agents
    assert server.agents[aid]["hostname"] == "SHARED"


# ── Upload error branches ─────────────────────────────────────────

def test_upload_invalid_base64(listener_client):
    """Invalid base64 content returns 400."""
    r = listener_client.post("/upload", json={"filename": "test.txt", "content": "not!valid!base64!!!"})
    assert r.status_code == 400
    assert "base64" in r.get_json()["error"].lower()


def test_upload_no_storage_dir(server, listener_client):
    """Upload with no storage_dir configured returns 500."""
    # The listener fixture has a storage_dir set. We need a listener without one.
    from uuid import uuid4
    from paradigm.server.listeners import Listener
    lsnr = Listener(
        listener_id=str(uuid4()),
        name="no-storage",
        bind_host="127.0.0.1",
        bind_port=0,
        callback_host="10.0.0.1",
        callback_port=8443,
        tls=False,
        storage_dir=None,
        agents=server.agents,
        jobs=server.jobs,
        queue=server.queue,
        results=server.results,
    )
    lsnr.app.config["TESTING"] = True
    with lsnr.app.test_client() as c:
        content = base64.b64encode(b"hello").decode()
        r = c.post("/upload", json={"filename": "test.txt", "content": content})
        assert r.status_code == 500
        assert "storage_dir" in r.get_json()["error"]


# ── Checkin edge cases ────────────────────────────────────────────

def test_checkin_no_id(listener_client):
    """Checkin with no id field triggers re-register."""
    r = listener_client.post("/checkin", json={})
    assert r.status_code == 200
    assert r.get_json()["action"] == "re-register"


def test_checkin_updates_metadata(listener_client, server):
    """Checkin updates cwd and last_seen on known agent."""
    aid = listener_client.post("/register", json={"hostname": "H", "username": "U", "pid": 1}).get_json()["id"]
    old_last_seen = server.agents[aid]["last_seen"]

    import time
    time.sleep(0.01)

    listener_client.post("/checkin", json={"id": aid, "cwd": "C:\\new\\path", "hostname": "H2"})
    assert server.agents[aid]["cwd"] == "C:\\new\\path"
    assert server.agents[aid]["hostname"] == "H2"
    assert server.agents[aid]["last_seen"] >= old_last_seen


def test_checkin_updates_arch_and_proc(listener_client, server):
    """Checkin updates arch and proc fields."""
    aid = listener_client.post("/register", json={
        "hostname": "H", "username": "U", "pid": 1,
        "arch": "x86", "proc": "cmd",
    }).get_json()["id"]
    assert server.agents[aid]["arch"] == "x86"
    assert server.agents[aid]["proc"] == "cmd"

    listener_client.post("/checkin", json={"id": aid, "arch": "x64", "proc": "powershell"})
    assert server.agents[aid]["arch"] == "x64"
    assert server.agents[aid]["proc"] == "powershell"


def test_register_stores_sleep(listener_client, server):
    """Registration with sleep stores it in the agent dict."""
    r = listener_client.post("/register", json={
        "hostname": "H", "username": "U", "pid": 1, "sleep": 5,
    })
    aid = r.get_json()["id"]
    assert server.agents[aid]["sleep"] == 5


def test_checkin_updates_sleep(listener_client, server):
    """Checkin updates sleep field."""
    aid = listener_client.post("/register", json={
        "hostname": "H", "username": "U", "pid": 1, "sleep": 2,
    }).get_json()["id"]
    assert server.agents[aid]["sleep"] == 2

    listener_client.post("/checkin", json={"id": aid, "sleep": 10})
    assert server.agents[aid]["sleep"] == 10


# ── Inwards edge cases ───────────────────────────────────────────

def test_inwards_no_id_param(listener_client):
    """Inwards with no id query param triggers re-register."""
    r = listener_client.get("/inwards")
    assert r.status_code == 200
    assert r.get_json()["action"] == "re-register"


def test_inwards_dispatched_job_at_head(listener_client, server):
    """Already-dispatched job at head of queue → returns 204 (else: break)."""
    aid = listener_client.post("/register", json={"hostname": "H", "username": "U", "pid": 1}).get_json()["id"]
    jid = server.enqueue("cmd", aid)

    # Dispatch it (first poll)
    r = listener_client.get(f"/inwards?id={aid}")
    assert r.status_code == 200
    assert server.jobs[jid]["status"] == "dispatched"

    # Job is now dispatched but still at head of queue.
    # Second poll should return 204 (hits `else: break`).
    r2 = listener_client.get(f"/inwards?id={aid}")
    assert r2.status_code == 204


def test_inwards_completed_job_at_head_gets_popped(listener_client, server):
    """Completed job at head of queue gets popped, agent gets next pending job."""
    aid = listener_client.post("/register", json={"hostname": "H", "username": "U", "pid": 1}).get_json()["id"]
    jid1 = server.enqueue("cmd1", aid)
    jid2 = server.enqueue("cmd2", aid)

    # Dispatch first job
    listener_client.get(f"/inwards?id={aid}")
    # Mark first job as completed
    server.jobs[jid1]["status"] = "completed"

    # Next poll: completed job at head should be popped, cmd2 dispatched
    r = listener_client.get(f"/inwards?id={aid}")
    assert r.status_code == 200
    assert r.get_json()["op"] == "cmd2"

    # Verify the completed job was removed from queue
    assert jid1 not in list(server.queue)


def test_inwards_failed_job_at_head_gets_popped(listener_client, server):
    """Failed job at head of queue gets popped."""
    aid = listener_client.post("/register", json={"hostname": "H", "username": "U", "pid": 1}).get_json()["id"]
    jid1 = server.enqueue("cmd1", aid)
    jid2 = server.enqueue("cmd2", aid)

    # Dispatch first job and mark as failed
    listener_client.get(f"/inwards?id={aid}")
    server.jobs[jid1]["status"] = "failed"

    # Next poll: failed job at head should be popped
    r = listener_client.get(f"/inwards?id={aid}")
    assert r.status_code == 200
    assert r.get_json()["op"] == "cmd2"


# ── Outwards edge cases ──────────────────────────────────────────

def test_outwards_job_not_at_queue_head(listener_client, server):
    """Complete a job that is NOT at head of queue — queue head preserved."""
    aid = listener_client.post("/register", json={"hostname": "H", "username": "U", "pid": 1}).get_json()["id"]
    jid1 = server.enqueue("cmd1", aid)
    jid2 = server.enqueue("cmd2", aid)

    # Dispatch both: first poll gets cmd1
    r1 = listener_client.get(f"/inwards?id={aid}")
    assert r1.get_json()["op"] == "cmd1"

    # Mark cmd1 completed, dispatch cmd2
    server.jobs[jid1]["status"] = "completed"
    r2 = listener_client.get(f"/inwards?id={aid}")
    assert r2.get_json()["op"] == "cmd2"

    # Now post result for cmd2 — jid2 may or may not be at queue head
    r = listener_client.post("/outwards", json={"id": jid2, "ok": True, "result": "done", "cwd": ""})
    assert r.status_code == 200
    assert server.jobs[jid2]["status"] == "completed"


# ── to_dict with TLS ─────────────────────────────────────────────

def test_to_dict_tls(server):
    """to_dict with TLS enabled returns https URL and thumbprint."""
    from uuid import uuid4
    from paradigm.server.listeners import Listener
    from paradigm.server.listeners.http import _generate_self_signed_cert

    cert_pem, key_pem, thumbprint = _generate_self_signed_cert("10.0.0.1")
    lsnr = Listener(
        listener_id=str(uuid4()),
        name="tls-test",
        bind_host="0.0.0.0",
        bind_port=9443,
        callback_host="10.0.0.1",
        callback_port=9443,
        tls=True,
        storage_dir=server.storage_dir,
        agents=server.agents,
        jobs=server.jobs,
        queue=server.queue,
        results=server.results,
        tls_cert_pem=cert_pem,
        tls_key_pem=key_pem,
        tls_thumbprint=thumbprint,
    )
    d = lsnr.to_dict()
    assert d["tls"] is True
    assert d["url"].startswith("https://")
    assert d["tls_thumbprint"] == thumbprint
    assert len(thumbprint) == 64
    assert d["alive"] is False  # not started


def test_agent_ps1_tls_pinned(server):
    """TLS listener's /agent.ps1 contains pinned thumbprint, not TrustAll."""
    from paradigm.server.listeners import Listener

    lsnr = Listener.from_request(
        {"bind_port": 0, "callback_host": "10.0.0.1", "bind_host": "127.0.0.1", "tls": True},
        "pin-test-001",
        storage_dir=server.storage_dir,
        agents=server.agents,
        jobs=server.jobs,
        queue=server.queue,
        results=server.results,
    )
    lsnr.app.config["TESTING"] = True
    with lsnr.app.test_client() as c:
        r = c.get("/agent.ps1")
        script = r.data.decode()
    assert "PinCheck" in script
    assert "TrustAll" not in script
    assert lsnr.tls_thumbprint in script
    assert "SHA256" in script


# ── DB persistence ───────────────────────────────────────────────

def test_inwards_persists_dispatched_status(listener_client, server):
    """Dispatching a job via /inwards persists the status change to the DB."""
    aid = listener_client.post("/register", json={"hostname": "H", "username": "U", "pid": 1}).get_json()["id"]
    jid = server.enqueue("whoami", aid)

    listener_client.get(f"/inwards?id={aid}")

    # Verify the DB has the dispatched status
    db_jobs = server.db.load_jobs()
    assert db_jobs[jid]["status"] == "dispatched"
    assert db_jobs[jid]["dispatched_at"] is not None


def test_outwards_persists_completed_job(listener_client, server):
    """Posting a result via /outwards persists both job status and result to the DB."""
    aid = listener_client.post("/register", json={"hostname": "H", "username": "U", "pid": 1}).get_json()["id"]
    jid = server.enqueue("whoami", aid)
    listener_client.get(f"/inwards?id={aid}")

    listener_client.post("/outwards", json={"id": jid, "ok": True, "result": "admin", "cwd": "C:\\"})

    # Job status persisted
    db_jobs = server.db.load_jobs()
    assert db_jobs[jid]["status"] == "completed"
    assert db_jobs[jid]["completed_at"] is not None

    # Result persisted
    db_results = server.db.load_results()
    assert jid in db_results
    assert db_results[jid]["ok"] is True
    assert db_results[jid]["result"] == "admin"
    assert db_results[jid]["cwd"] == "C:\\"


def test_outwards_persists_failed_job(listener_client, server):
    """Failed job results are persisted to the DB."""
    aid = listener_client.post("/register", json={"hostname": "H", "username": "U", "pid": 1}).get_json()["id"]
    jid = server.enqueue("badcmd", aid)
    listener_client.get(f"/inwards?id={aid}")

    listener_client.post("/outwards", json={"id": jid, "ok": False, "result": "not found", "cwd": ""})

    db_jobs = server.db.load_jobs()
    assert db_jobs[jid]["status"] == "failed"

    db_results = server.db.load_results()
    assert db_results[jid]["ok"] is False
    assert db_results[jid]["result"] == "not found"


def test_enqueue_persists_pending_job(listener_client, server):
    """server.enqueue() persists the job to the DB as pending."""
    aid = listener_client.post("/register", json={"hostname": "H", "username": "U", "pid": 1}).get_json()["id"]
    jid = server.enqueue("whoami", aid)

    db_jobs = server.db.load_jobs()
    assert jid in db_jobs
    assert db_jobs[jid]["status"] == "pending"
    assert db_jobs[jid]["op"] == "whoami"
    assert db_jobs[jid]["agent_id"] == aid


def test_full_lifecycle_db_persistence(listener_client, server):
    """Full lifecycle: enqueue → dispatch → complete — all states persisted."""
    aid = listener_client.post("/register", json={"hostname": "H", "username": "U", "pid": 1}).get_json()["id"]

    # Enqueue
    jid = server.enqueue("hostname", aid)
    assert server.db.load_jobs()[jid]["status"] == "pending"

    # Dispatch
    listener_client.get(f"/inwards?id={aid}")
    assert server.db.load_jobs()[jid]["status"] == "dispatched"

    # Complete
    listener_client.post("/outwards", json={"id": jid, "ok": True, "result": "WIN10", "cwd": "C:\\"})
    assert server.db.load_jobs()[jid]["status"] == "completed"
    assert server.db.load_results()[jid]["result"] == "WIN10"
