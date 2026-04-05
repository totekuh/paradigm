"""Tests for ParadigmServer control API routes and methods."""
import os
from pathlib import Path

from paradigm.server import ParadigmServer
from paradigm.utils import now

_REPO_DIST = str(Path(__file__).resolve().parent.parent / "client" / "dist")


# ── Helper to populate agents directly ────────────────────────────
def _add_agent(server, hostname="H", username="U", pid=1, ip="127.0.0.1",
               arch="x64", proc="powershell", sleep=2):
    from uuid import uuid4
    aid = str(uuid4())
    server.agents[aid] = {
        "id": aid,
        "hostname": hostname,
        "username": username,
        "pid": pid,
        "arch": arch,
        "proc": proc,
        "sleep": sleep,
        "ip": ip,
        "first_seen": now(),
        "last_seen": now(),
        "cwd": "",
    }
    return aid


# ── Control API: agents ─────────────────────────────────────────────

def test_list_agents_empty(client):
    r = client.get("/agents")
    assert r.status_code == 200
    assert r.get_json() == []


def test_list_agents_populated(client, server):
    _add_agent(server)
    r = client.get("/agents")
    assert len(r.get_json()) == 1


def test_get_agent_info(client, server):
    aid = _add_agent(server, hostname="WIN10")
    r = client.get(f"/agents/{aid}")
    assert r.status_code == 200
    assert r.get_json()["hostname"] == "WIN10"


def test_get_agent_not_found(client):
    r = client.get("/agents/nonexistent")
    assert r.status_code == 404


def test_delete_agent_api(client, server):
    aid = _add_agent(server)
    r = client.delete(f"/agents/{aid}")
    assert r.status_code == 200
    assert r.get_json()["status"] == "deleted"
    # confirm gone
    r2 = client.get(f"/agents/{aid}")
    assert r2.status_code == 404


def test_delete_agent_not_found(client):
    r = client.delete("/agents/nonexistent")
    assert r.status_code == 404


# ── Control API: jobs ───────────────────────────────────────────────

def test_enqueue_job_api(client, server):
    aid = _add_agent(server)
    r = client.post("/jobs", json={"agent_id": aid, "op": "hostname"})
    assert r.status_code == 200
    data = r.get_json()
    assert data["op"] == "hostname"
    assert data["agent_id"] == aid


def test_enqueue_job_missing_fields(client):
    r = client.post("/jobs", json={"agent_id": "x"})
    assert r.status_code == 400


def test_enqueue_job_unknown_agent(client):
    r = client.post("/jobs", json={"agent_id": "fake", "op": "cmd"})
    assert r.status_code == 404


def test_job_info(client, server):
    aid = _add_agent(server)
    jid = server.enqueue("whoami", aid)
    r = client.get(f"/jobs/{jid}")
    assert r.status_code == 200
    assert r.get_json()["op"] == "whoami"


def test_job_not_found(client):
    r = client.get("/jobs/nonexistent")
    assert r.status_code == 404


# ── Cancel jobs ────────────────────────────────────────────────────

def test_cancel_pending_job(client, server):
    aid = _add_agent(server)
    jid = server.enqueue("sleep 30", aid)
    assert jid in [j for j in server.queue]
    r = client.delete(f"/jobs/{jid}")
    assert r.status_code == 200
    data = r.get_json()
    assert data["status"] == "cancelled"
    assert data["id"] == jid
    assert server.jobs[jid]["status"] == "cancelled"
    assert server.jobs[jid]["completed_at"] is not None
    assert jid not in list(server.queue)


def test_cancel_job_not_found(client):
    r = client.delete("/jobs/nonexistent")
    assert r.status_code == 404


def test_cancel_dispatched_job(client, server):
    aid = _add_agent(server)
    jid = server.enqueue("whoami", aid)
    server.jobs[jid]["status"] = "dispatched"
    r = client.delete(f"/jobs/{jid}")
    assert r.status_code == 409


def test_cancel_completed_job(client, server):
    aid = _add_agent(server)
    jid = server.enqueue("whoami", aid)
    server.jobs[jid]["status"] = "completed"
    r = client.delete(f"/jobs/{jid}")
    assert r.status_code == 409


def test_status_includes_cancelled_count(client, server):
    aid = _add_agent(server)
    jid = server.enqueue("sleep 30", aid)
    client.delete(f"/jobs/{jid}")
    r = client.get("/status")
    data = r.get_json()
    assert data["cancelled"] == 1


# ── Status ──────────────────────────────────────────────────────────

def test_status_empty(client):
    r = client.get("/status")
    assert r.status_code == 200
    data = r.get_json()
    assert data["agents"] == 0
    assert data["queue"] == 0
    assert data["listeners"] == 0


def test_status_counts(client, server):
    aid = _add_agent(server)
    server.enqueue("cmd1", aid)
    server.enqueue("cmd2", aid)
    r = client.get("/status")
    data = r.get_json()
    assert data["agents"] == 1
    assert data["pending"] == 2


# ── delete_agent method (index + UUID) ──────────────────────────────

def test_delete_agent_by_uuid(server):
    server.agents["uuid-1234"] = {
        "id": "uuid-1234", "hostname": "H", "username": "U",
        "pid": 1, "arch": "x64", "proc": "powershell", "sleep": 2,
        "ip": "127.0.0.1", "first_seen": "", "last_seen": "", "cwd": ""
    }
    server.delete_agent("uuid-1234")
    assert "uuid-1234" not in server.agents


def test_delete_agent_by_index(server):
    server.agents["uuid-aaaa"] = {
        "id": "uuid-aaaa", "hostname": "H", "username": "U",
        "pid": 1, "arch": "x64", "proc": "powershell", "sleep": 2,
        "ip": "127.0.0.1", "first_seen": "", "last_seen": "", "cwd": ""
    }
    server.delete_agent("1")  # first agent = index 1
    assert "uuid-aaaa" not in server.agents


def test_delete_agent_bad_index(server, capsys):
    server.delete_agent("999")
    captured = capsys.readouterr()
    assert "no such agent" in captured.out.lower() or "ERR" in captured.out


# ── Listener management API ────────────────────────────────────────

def test_create_listener(client, server):
    r = client.post("/listeners", json={
        "bind_port": 9999,
        "callback_host": "10.0.0.1",
        "bind_host": "127.0.0.1",
    })
    assert r.status_code == 200
    data = r.get_json()
    assert "id" in data
    assert data["bind_port"] == 9999
    assert data["callback_host"] == "10.0.0.1"
    # cleanup
    lid = data["id"]
    server.listeners[lid].stop()
    del server.listeners[lid]


def test_list_listeners_empty(client):
    r = client.get("/listeners")
    assert r.status_code == 200
    assert r.get_json() == []


def test_list_listeners_populated(client, server):
    r = client.post("/listeners", json={
        "bind_port": 9998,
        "callback_host": "10.0.0.1",
        "bind_host": "127.0.0.1",
    })
    lid = r.get_json()["id"]
    r2 = client.get("/listeners")
    assert r2.status_code == 200
    assert len(r2.get_json()) == 1
    # cleanup
    server.listeners[lid].stop()
    del server.listeners[lid]


def test_delete_listener(client, server):
    r = client.post("/listeners", json={
        "bind_port": 9997,
        "callback_host": "10.0.0.1",
        "bind_host": "127.0.0.1",
    })
    lid = r.get_json()["id"]
    r2 = client.delete(f"/listeners/{lid}")
    assert r2.status_code == 200
    assert r2.get_json()["status"] == "deleted"
    assert lid not in server.listeners


def test_create_listener_missing_fields(client):
    r = client.post("/listeners", json={"bind_port": 9996})
    assert r.status_code == 400


def test_delete_listener_not_found(client):
    r = client.delete("/listeners/nonexistent")
    assert r.status_code == 404


# ── Status with all job states ────────────────────────────────────

def test_status_all_job_states(client, server):
    """Verify dispatched/completed/failed counters work."""
    aid = _add_agent(server)

    # Create jobs in different states
    jid1 = server.enqueue("cmd1", aid)  # pending
    jid2 = server.enqueue("cmd2", aid)
    jid3 = server.enqueue("cmd3", aid)
    jid4 = server.enqueue("cmd4", aid)

    # Manually set states
    server.jobs[jid2]["status"] = "dispatched"
    server.jobs[jid3]["status"] = "completed"
    server.jobs[jid4]["status"] = "failed"

    r = client.get("/status")
    data = r.get_json()
    assert data["pending"] == 1
    assert data["dispatched"] == 1
    assert data["completed"] == 1
    assert data["failed"] == 1
    assert data["jobs_total"] == 4


# ── Job result merging ────────────────────────────────────────────

def test_job_info_with_result(client, server):
    """GET /jobs/<id> merges job + result dicts."""
    aid = _add_agent(server)
    jid = server.enqueue("whoami", aid)
    server.jobs[jid]["status"] = "completed"
    server.results[jid] = {
        "ok": True,
        "result": "corp\\admin",
        "cwd": "C:\\Users\\admin",
        "agent_id": aid,
    }

    r = client.get(f"/jobs/{jid}")
    assert r.status_code == 200
    data = r.get_json()
    assert data["op"] == "whoami"
    assert data["ok"] is True
    assert data["result"] == "corp\\admin"
    assert data["status"] == "completed"


# ── delete_agent method — UUID not found ──────────────────────────

def test_delete_agent_uuid_not_found(server, capsys):
    """delete_agent with a UUID not in agents dict."""
    server.delete_agent("nonexistent-uuid")
    captured = capsys.readouterr()
    assert "no such agent" in captured.out.lower() or "ERR" in captured.out


# ── POST /jobs with empty body ────────────────────────────────────

def test_enqueue_job_no_body(client):
    """POST /jobs with no JSON body."""
    r = client.post("/jobs", content_type="application/json")
    assert r.status_code == 400


# ── Stager endpoint ──────────────────────────────────────────────────

def test_stager_endpoint(client, server):
    """GET /listeners/<id>/stager returns stager oneliners."""
    r = client.post("/listeners", json={
        "bind_port": 0,
        "callback_host": "10.0.0.1",
        "callback_port": 8443,
        "bind_host": "127.0.0.1",
    })
    lid = r.get_json()["id"]

    r2 = client.get(f"/listeners/{lid}/stager")
    assert r2.status_code == 200
    data = r2.get_json()
    assert "10.0.0.1" in data["url"]
    assert "8443" in data["url"]
    assert data["download_cradle"].startswith("IEX")
    assert data["encoded_command"].startswith("powershell -ep bypass -w hidden -enc ")
    assert "Start-Process" in data["start_process"]
    assert "Invoke-WmiMethod" in data["wmi_create"]
    assert "schtasks" in data["schtasks"]

    # cleanup
    server.listeners[lid].stop()
    del server.listeners[lid]


def test_stager_endpoint_tls(client, server):
    """GET /listeners/<id>/stager with TLS includes pinned tls_prefix."""
    r = client.post("/listeners", json={
        "bind_port": 0,
        "callback_host": "10.0.0.1",
        "callback_port": 9443,
        "bind_host": "127.0.0.1",
        "tls": True,
    })
    lid = r.get_json()["id"]

    r2 = client.get(f"/listeners/{lid}/stager")
    assert r2.status_code == 200
    data = r2.get_json()
    assert data["url"].startswith("https://")
    # Must contain pinned validation, not blind trust
    assert "SHA256" in data["tls_prefix"]
    assert "$true" not in data["tls_prefix"]
    # Thumbprint from listener must be embedded
    listener = server.listeners[lid]
    assert listener.tls_thumbprint in data["tls_prefix"]

    listener.stop()
    del server.listeners[lid]


def test_stager_endpoint_not_found(client):
    """GET /listeners/<nonexistent>/stager returns 404."""
    r = client.get("/listeners/nonexistent/stager")
    assert r.status_code == 404


# ── Payload types endpoint ────────────────────────────────────────

def test_payload_types_endpoint(client):
    """GET /payloads/types returns metadata grouped by listener type."""
    r = client.get("/payloads/types")
    assert r.status_code == 200
    data = r.get_json()
    assert "http" in data
    types = data["http"]
    assert len(types) >= 1
    ps = types[0]
    assert ps["name"] == "powershell"
    assert ps["label"] == "PowerShell"
    assert ps["platform"] == "windows"
    assert "description" in ps


def test_payload_types_requires_auth(server):
    """GET /payloads/types without auth returns 401."""
    server.app.config["TESTING"] = True
    with server.app.test_client() as c:
        r = c.get("/payloads/types")
        assert r.status_code == 401


# ── Listener persistence ──────────────────────────────────────────

def test_create_listener_writes_db(client, server):
    """Creating a listener writes to the database."""
    r = client.post("/listeners", json={
        "bind_port": 0,
        "callback_host": "10.0.0.1",
        "bind_host": "127.0.0.1",
    })
    lid = r.get_json()["id"]
    data = server.db.load_listeners()
    assert len(data) == 1
    assert data[0]["id"] == lid
    assert data[0]["callback_host"] == "10.0.0.1"
    # cleanup
    server.listeners[lid].stop()


def test_delete_listener_updates_db(client, server):
    """Deleting a listener updates the database."""
    r1 = client.post("/listeners", json={
        "bind_port": 0,
        "callback_host": "10.0.0.1",
        "bind_host": "127.0.0.1",
    })
    r2 = client.post("/listeners", json={
        "bind_port": 0,
        "callback_host": "10.0.0.2",
        "bind_host": "127.0.0.1",
    })
    lid1 = r1.get_json()["id"]
    lid2 = r2.get_json()["id"]

    # Delete the first
    client.delete(f"/listeners/{lid1}")

    data = server.db.load_listeners()
    assert len(data) == 1
    assert data[0]["id"] == lid2

    # cleanup
    server.listeners[lid2].stop()


def test_load_listeners_on_startup_db(server):
    """A fresh server loads listeners from existing database."""
    server.db.save_listener(
        "persist-test-0001", "saved-listener", "http",
        {
            "id": "persist-test-0001",
            "name": "saved-listener",
            "type": "http",
            "bind_host": "127.0.0.1",
            "bind_port": 0,
            "callback_host": "10.0.0.99",
            "callback_port": 8443,
            "tls": False,
        },
    )

    # Create a fresh server pointing at the same storage_dir
    srv2 = ParadigmServer(
        bind_ip="127.0.0.1",
        bind_port=0,
        tls=False,
        storage_dir=server.storage_dir,
        dist_dir=_REPO_DIST,
    )
    assert "persist-test-0001" in srv2.listeners
    lsnr = srv2.listeners["persist-test-0001"]
    assert lsnr.callback_host == "10.0.0.99"
    assert lsnr.name == "saved-listener"
    lsnr.stop()


# ── Chat API ─────────────────────────────────────────────────────

def test_chat_get_empty(client):
    """GET /chat returns empty list initially."""
    r = client.get("/chat")
    assert r.status_code == 200
    assert r.get_json() == []


def test_chat_post_and_get(client):
    """POST /chat creates a message, GET /chat returns it."""
    r = client.post("/chat", json={"message": "hello operators"})
    assert r.status_code == 200
    msg = r.get_json()
    assert msg["message"] == "hello operators"
    assert msg["username"] == "paradigm"
    assert "id" in msg
    assert "timestamp" in msg

    r2 = client.get("/chat")
    messages = r2.get_json()
    assert len(messages) == 1
    assert messages[0]["id"] == msg["id"]


def test_chat_post_empty_message(client):
    """POST /chat with empty message returns 400."""
    r = client.post("/chat", json={"message": ""})
    assert r.status_code == 400

    r2 = client.post("/chat", json={"message": "   "})
    assert r2.status_code == 400


def test_chat_post_no_body(client):
    """POST /chat with no JSON body returns 400."""
    r = client.post("/chat", content_type="application/json")
    assert r.status_code == 400


def test_chat_requires_auth(server):
    """Chat endpoints require authentication."""
    server.app.config["TESTING"] = True
    with server.app.test_client() as c:
        r = c.get("/chat")
        assert r.status_code == 401

        r2 = c.post("/chat", json={"message": "hi"}, content_type="application/json")
        assert r2.status_code == 401


def test_chat_deque_caps_at_500(client, server):
    """Chat deque evicts oldest messages beyond 500 (Bug S2)."""
    import collections
    assert isinstance(server.chat_messages, collections.deque)

    # Send 510 messages
    for i in range(510):
        r = client.post("/chat", json={"message": f"msg-{i:04d}"})
        assert r.status_code == 200

    # In-memory deque capped at 500
    assert len(server.chat_messages) == 500

    # GET /chat returns at most 500
    r = client.get("/chat")
    messages = r.get_json()
    assert len(messages) == 500

    # Oldest messages (0-9) should be evicted, newest (510) should be present
    texts = [m["message"] for m in messages]
    assert "msg-0000" not in texts
    assert "msg-0009" not in texts
    assert "msg-0509" in texts


def test_max_content_length_rejects_oversized_body(client):
    """MAX_CONTENT_LENGTH rejects requests >16MB with 413 (Bug S9)."""
    # Create a payload larger than 16MB
    oversized = "x" * (16 * 1024 * 1024 + 1)
    r = client.post("/jobs", json={"agent_id": "fake", "op": oversized})
    assert r.status_code == 413


# ── Listener persistence ──────────────────────────────────────────

# ── Secretsdump endpoint ──────────────────────────────────────────

import base64


def test_secretsdump_missing_fields(client):
    """POST /secretsdump with missing fields returns 400."""
    r = client.post("/secretsdump", json={"sam": "abc"})
    assert r.status_code == 400
    assert "missing" in r.get_json()["error"]


def test_secretsdump_invalid_base64(client):
    """POST /secretsdump with invalid base64 returns 400."""
    r = client.post("/secretsdump", json={
        "sam": "!!!invalid!!!",
        "system": "also-bad",
        "security": "not-base64",
    })
    assert r.status_code == 400
    assert "base64" in r.get_json()["error"].lower()


def test_secretsdump_impacket_not_found(client, monkeypatch):
    """POST /secretsdump returns 500 when impacket is not installed."""
    import subprocess as _subprocess

    original_run = _subprocess.run

    def fake_run(cmd, **kwargs):
        if cmd[0] == "impacket-secretsdump":
            raise FileNotFoundError("No such file or directory: 'impacket-secretsdump'")
        return original_run(cmd, **kwargs)

    monkeypatch.setattr(_subprocess, "run", fake_run)

    sam_b64 = base64.b64encode(b"fake-sam-data").decode()
    sys_b64 = base64.b64encode(b"fake-system-data").decode()
    sec_b64 = base64.b64encode(b"fake-security-data").decode()

    r = client.post("/secretsdump", json={
        "sam": sam_b64,
        "system": sys_b64,
        "security": sec_b64,
    })
    assert r.status_code == 500
    assert "impacket" in r.get_json()["error"].lower()


def test_secretsdump_success(client, monkeypatch):
    """POST /secretsdump with mocked subprocess returns 200."""
    import subprocess as _subprocess

    original_run = _subprocess.run

    def fake_run(cmd, **kwargs):
        if cmd[0] == "impacket-secretsdump":
            return _subprocess.CompletedProcess(
                args=cmd,
                returncode=0,
                stdout="Administrator:500:aad3b435b51404eeaad3b435b51404ee:31d6cfe0d16ae931b73c59d7e0c089c0:::\nGuest:501:aad3b435b51404eeaad3b435b51404ee:31d6cfe0d16ae931b73c59d7e0c089c0:::\n",
                stderr="",
            )
        return original_run(cmd, **kwargs)

    monkeypatch.setattr(_subprocess, "run", fake_run)

    sam_b64 = base64.b64encode(b"fake-sam-data").decode()
    sys_b64 = base64.b64encode(b"fake-system-data").decode()
    sec_b64 = base64.b64encode(b"fake-security-data").decode()

    r = client.post("/secretsdump", json={
        "sam": sam_b64,
        "system": sys_b64,
        "security": sec_b64,
    })
    assert r.status_code == 200
    data = r.get_json()
    assert "Administrator:500:" in data["output"]
    assert "Guest:501:" in data["output"]


def test_secretsdump_requires_auth(server):
    """POST /secretsdump requires authentication."""
    server.app.config["TESTING"] = True
    with server.app.test_client() as c:
        r = c.post("/secretsdump", json={
            "sam": "abc",
            "system": "def",
            "security": "ghi",
        }, content_type="application/json")
        assert r.status_code == 401


# ── Listener persistence (continued) ─────────────────────────────

def test_load_listeners_skips_taken_port(server):
    """If a port is already in use, _load_listeners skips that entry."""
    import socket as sock

    # Grab a port and hold it open
    s = sock.socket(sock.AF_INET, sock.SOCK_STREAM)
    s.setsockopt(sock.SOL_SOCKET, sock.SO_REUSEADDR, 1)
    s.bind(("127.0.0.1", 0))
    taken_port = s.getsockname()[1]
    s.listen(1)

    server.db.save_listener(
        "will-fail", "blocked-listener", "http",
        {
            "id": "will-fail",
            "name": "blocked-listener",
            "type": "http",
            "bind_host": "127.0.0.1",
            "bind_port": taken_port,
            "callback_host": "10.0.0.1",
            "callback_port": taken_port,
            "tls": False,
        },
    )

    try:
        # Should not crash — just skip the listener
        srv2 = ParadigmServer(
            bind_ip="127.0.0.1",
            bind_port=0,
            tls=False,
            storage_dir=server.storage_dir,
            dist_dir=_REPO_DIST,
        )
        assert "will-fail" not in srv2.listeners
    finally:
        s.close()


# ── Snaffler routes ─────────────────────────────────────────────────

def test_snaffler_check_missing_entries(client):
    """POST /snaffler/check without entries returns 400."""
    r = client.post("/snaffler/check", json={})
    assert r.status_code == 400
    assert "entries" in r.get_json()["error"]


def test_snaffler_content_missing_files(client):
    """POST /snaffler/content without files returns 400."""
    r = client.post("/snaffler/content", json={})
    assert r.status_code == 400
    assert "files" in r.get_json()["error"]


def test_snaffler_check_import_error(client, monkeypatch):
    """If snaffler-ng is not installed, returns 500 with install instructions."""
    import builtins
    real_import = builtins.__import__

    def mock_import(name, *args, **kwargs):
        if name == "snaffler":
            raise ImportError("No module named 'snaffler'")
        return real_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", mock_import)
    r = client.post("/snaffler/check", json={"entries": [{"path": "C:\\test.txt", "size": 100, "mtime": 0}]})
    assert r.status_code == 500
    assert "snaffler-ng" in r.get_json()["error"]


def test_snaffler_content_import_error(client, monkeypatch):
    """If snaffler-ng is not installed for /content, returns 500."""
    import builtins
    real_import = builtins.__import__

    def mock_import(name, *args, **kwargs):
        if name == "snaffler":
            raise ImportError("No module named 'snaffler'")
        return real_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", mock_import)
    r = client.post("/snaffler/content", json={"files": [{"path": "C:\\test.txt", "size": 100, "mtime": 0, "content_b64": "dGVzdA=="}]})
    assert r.status_code == 500
    assert "snaffler-ng" in r.get_json()["error"]


def test_snaffler_check_auth_required(server):
    """Snaffler routes require auth."""
    server.app.config["TESTING"] = True
    with server.app.test_client() as c:
        r = c.post("/snaffler/check", json={"entries": []})
        assert r.status_code == 401


# --- Integration tests using real snaffler-ng ---

def test_snaffler_check_snaffle_by_filename(client):
    """check_file classifies sensitive filenames (id_rsa) as SNAFFLE immediately."""
    entries = [
        {"path": "C:\\Users\\admin\\.ssh\\id_rsa", "size": 1000, "mtime": 1700000000},
        {"path": "C:\\Windows\\notepad.exe", "size": 300, "mtime": 1700000000},
    ]
    r = client.post("/snaffler/check", json={"entries": entries})
    assert r.status_code == 200
    data = r.get_json()
    assert len(data["matched"]) == 1
    m = data["matched"][0]
    assert m["path"] == "C:\\Users\\admin\\.ssh\\id_rsa"
    assert m["triage"] == "BLACK"
    assert m["triage_level"] == 3
    assert m["rule_name"]  # non-empty rule name
    assert isinstance(m["size"], int)


def test_snaffler_check_needs_content(client):
    """check_file returns needs_content for files that require content scanning."""
    entries = [
        {"path": "C:\\app\\web.config", "size": 5000, "mtime": 1700000000},
        {"path": "C:\\app\\deploy.ps1", "size": 2000, "mtime": 1700000000},
    ]
    r = client.post("/snaffler/check", json={"entries": entries})
    assert r.status_code == 200
    data = r.get_json()
    assert len(data["needs_content"]) >= 1
    paths = [nc["path"] for nc in data["needs_content"]]
    # At least one should need content scanning
    assert any("web.config" in p or "deploy.ps1" in p for p in paths)
    # mtime should be echoed back as a number
    for nc in data["needs_content"]:
        assert isinstance(nc["mtime"], (int, float))


def test_snaffler_check_discards_irrelevant(client):
    """check_file discards files with no interesting extension."""
    entries = [
        {"path": "C:\\Windows\\System32\\logo.bmp", "size": 100000, "mtime": 1700000000},
    ]
    r = client.post("/snaffler/check", json={"entries": entries})
    assert r.status_code == 200
    data = r.get_json()
    assert len(data["matched"]) == 0
    assert len(data["needs_content"]) == 0


def test_snaffler_check_mixed_batch(client):
    """Mixed batch: some snaffle, some need content, some discard."""
    entries = [
        {"path": "C:\\Users\\admin\\.ssh\\id_rsa", "size": 1000, "mtime": 1700000000},
        {"path": "C:\\app\\web.config", "size": 5000, "mtime": 1700000000},
        {"path": "C:\\app\\logo.png", "size": 50000, "mtime": 1700000000},
        {"path": "C:\\app\\appsettings.json", "size": 800, "mtime": 1700000000},
    ]
    r = client.post("/snaffler/check", json={"entries": entries})
    assert r.status_code == 200
    data = r.get_json()
    # id_rsa should be matched immediately
    matched_paths = [m["path"] for m in data["matched"]]
    assert "C:\\Users\\admin\\.ssh\\id_rsa" in matched_paths
    # All matched entries must have valid triage fields
    for m in data["matched"]:
        assert m["triage"] in ("BLACK", "RED", "YELLOW", "GREEN")
        assert m["triage_level"] in (0, 1, 2, 3)
        assert isinstance(m["rule_name"], str)
        assert isinstance(m["match"], str)
        assert isinstance(m["context"], str)


def test_snaffler_check_empty_path_skipped(client):
    """Entries with empty path are skipped."""
    entries = [
        {"path": "", "size": 100, "mtime": 0},
        {"path": "C:\\Users\\admin\\.ssh\\id_rsa", "size": 1000, "mtime": 1700000000},
    ]
    r = client.post("/snaffler/check", json={"entries": entries})
    assert r.status_code == 200
    data = r.get_json()
    assert len(data["matched"]) == 1


def test_snaffler_check_with_options(client):
    """Options (min_interest, max_read_bytes) are passed to Snaffler."""
    entries = [
        {"path": "C:\\Users\\admin\\.ssh\\id_rsa", "size": 1000, "mtime": 1700000000},
    ]
    # HIGH min_interest — id_rsa is BLACK (level 3) so should still match
    r = client.post("/snaffler/check", json={
        "entries": entries,
        "options": {"min_interest": 3},
    })
    assert r.status_code == 200
    data = r.get_json()
    assert len(data["matched"]) == 1


def test_snaffler_content_scan_finds_credential(client):
    """scan_content detects credentials in file content."""
    import base64
    # web.config with connection string containing password
    content = b'''<configuration>
  <connectionStrings>
    <add name="MyDB" connectionString="Server=db.corp.local;Database=app;User Id=admin;Password=P@ssw0rd123;" />
  </connectionStrings>
</configuration>'''
    files = [
        {
            "path": "C:\\app\\web.config",
            "size": len(content),
            "mtime": 1700000000,
            "content_b64": base64.b64encode(content).decode(),
        },
    ]
    r = client.post("/snaffler/content", json={"files": files})
    assert r.status_code == 200
    data = r.get_json()
    assert len(data["matched"]) >= 1
    m = data["matched"][0]
    assert m["path"] == "C:\\app\\web.config"
    assert m["triage"] in ("BLACK", "RED", "YELLOW", "GREEN")
    assert m["triage_level"] in (0, 1, 2, 3)
    assert m["rule_name"]


def test_snaffler_content_scan_no_match(client):
    """scan_content returns empty matched for benign content."""
    import base64
    content = b"Hello World! This is a plain text file with nothing interesting."
    files = [
        {
            "path": "C:\\app\\readme.txt",
            "size": len(content),
            "mtime": 1700000000,
            "content_b64": base64.b64encode(content).decode(),
        },
    ]
    r = client.post("/snaffler/content", json={"files": files})
    assert r.status_code == 200
    data = r.get_json()
    assert len(data["matched"]) == 0


def test_snaffler_content_invalid_base64_skipped(client):
    """Files with invalid base64 are silently skipped."""
    files = [
        {"path": "C:\\app\\config.conf", "size": 100, "mtime": 1700000000, "content_b64": "!!!not-base64!!!"},
        {"path": "C:\\app\\other.conf", "size": 100, "mtime": 1700000000, "content_b64": ""},
    ]
    r = client.post("/snaffler/content", json={"files": files})
    assert r.status_code == 200
    data = r.get_json()
    assert data["matched"] == []


def test_snaffler_content_missing_path_skipped(client):
    """Files with empty path are skipped in content scan."""
    import base64
    files = [
        {"path": "", "size": 100, "mtime": 0, "content_b64": base64.b64encode(b"password=secret").decode()},
    ]
    r = client.post("/snaffler/content", json={"files": files})
    assert r.status_code == 200
    data = r.get_json()
    assert data["matched"] == []


def test_snaffler_full_two_phase_flow(client):
    """Integration: phase 1 (check) identifies needs_content, phase 2 (content) finds creds."""
    import base64

    # Phase 1: check file metadata
    entries = [
        {"path": "C:\\Users\\admin\\.ssh\\id_rsa", "size": 1000, "mtime": 1700000000},
        {"path": "C:\\app\\web.config", "size": 5000, "mtime": 1700000000},
        {"path": "C:\\app\\logo.png", "size": 50000, "mtime": 1700000000},
    ]
    r1 = client.post("/snaffler/check", json={"entries": entries})
    assert r1.status_code == 200
    check_data = r1.get_json()

    # id_rsa matched by filename
    assert any(m["path"].endswith("id_rsa") for m in check_data["matched"])

    # web.config needs content scan
    needs = check_data["needs_content"]
    config_needs = [n for n in needs if "web.config" in n["path"]]

    if config_needs:
        # Phase 2: scan content for files that need it
        content = b'''<configuration>
  <connectionStrings>
    <add name="DB" connectionString="Server=sql;User Id=sa;Password=hunter2;" />
  </connectionStrings>
</configuration>'''
        files = [{
            "path": config_needs[0]["path"],
            "size": config_needs[0]["size"],
            "mtime": config_needs[0]["mtime"],
            "content_b64": base64.b64encode(content).decode(),
        }]
        r2 = client.post("/snaffler/content", json={"files": files})
        assert r2.status_code == 200
        content_data = r2.get_json()
        # Should find the credential in web.config
        assert len(content_data["matched"]) >= 1
        assert content_data["matched"][0]["triage"] in ("BLACK", "RED", "YELLOW", "GREEN")


def test_snaffler_check_mtime_zero_ok(client):
    """mtime=0 (or null) is handled gracefully."""
    entries = [
        {"path": "C:\\Users\\admin\\.ssh\\id_rsa", "size": 1000, "mtime": 0},
        {"path": "C:\\Users\\admin\\.ssh\\id_rsa.pub", "size": 500},
    ]
    r = client.post("/snaffler/check", json={"entries": entries})
    assert r.status_code == 200


def test_snaffler_check_mtime_date_string(client):
    """mtime as Windows date string is parsed to epoch (backwards compat)."""
    entries = [
        {"path": "C:\\Users\\admin\\.ssh\\id_rsa", "size": 1000, "mtime": "5/8/2021 8:12:06 AM"},
    ]
    r = client.post("/snaffler/check", json={"entries": entries})
    assert r.status_code == 200
    data = r.get_json()
    assert len(data["matched"]) == 1


# ── Bug S1: delete_agent cancels pending jobs under lock ────────────

def test_delete_agent_cancels_pending_jobs(client, server):
    """Deleting an agent cancels all its pending jobs."""
    aid = _add_agent(server)
    jid1 = server.enqueue("cmd1", aid)
    jid2 = server.enqueue("cmd2", aid)
    # Mark one job as completed — should NOT be cancelled
    server.jobs[jid2]["status"] = "completed"

    r = client.delete(f"/agents/{aid}")
    assert r.status_code == 200

    # Pending job should be cancelled
    assert server.jobs[jid1]["status"] == "cancelled"
    assert server.jobs[jid1]["completed_at"] is not None
    assert jid1 not in list(server.queue)

    # Completed job should remain completed
    assert server.jobs[jid2]["status"] == "completed"


def test_delete_agent_cancels_jobs_not_other_agents(client, server):
    """Deleting an agent only cancels jobs for that agent, not others."""
    aid1 = _add_agent(server, hostname="A")
    aid2 = _add_agent(server, hostname="B")
    jid1 = server.enqueue("cmd1", aid1)
    jid2 = server.enqueue("cmd2", aid2)

    client.delete(f"/agents/{aid1}")

    assert server.jobs[jid1]["status"] == "cancelled"
    assert server.jobs[jid2]["status"] == "pending"
    assert jid2 in list(server.queue)


# ── Bug S5: port validation ─────────────────────────────────────────

def test_create_listener_invalid_port_string(client):
    """POST /listeners with non-numeric bind_port returns 400."""
    r = client.post("/listeners", json={
        "bind_port": "notanumber",
        "callback_host": "10.0.0.1",
    })
    assert r.status_code == 400
    assert "integer" in r.get_json()["error"].lower()


def test_create_listener_negative_port(client):
    """POST /listeners with bind_port=-1 returns 400."""
    r = client.post("/listeners", json={
        "bind_port": -1,
        "callback_host": "10.0.0.1",
    })
    assert r.status_code == 400
    assert "port" in r.get_json()["error"].lower()


def test_create_listener_port_too_high(client):
    """POST /listeners with bind_port=99999 returns 400."""
    r = client.post("/listeners", json={
        "bind_port": 99999,
        "callback_host": "10.0.0.1",
    })
    assert r.status_code == 400
    assert "port" in r.get_json()["error"].lower()


def test_create_listener_port_zero_valid(client, server):
    """POST /listeners with bind_port=0 (OS-assigned) succeeds."""
    r = client.post("/listeners", json={
        "bind_port": 0,
        "callback_host": "10.0.0.1",
        "bind_host": "127.0.0.1",
    })
    assert r.status_code == 200
    lid = r.get_json()["id"]
    server.listeners[lid].stop()
    del server.listeners[lid]


# ── S2/S3: AuthManager thread safety ─────────────────────────────

import threading


def test_auth_manager_concurrent_authenticate_validate(server):
    """Concurrent authenticate + validate_token should not crash (S2/S3)."""
    auth = server.auth
    # Create a test user
    auth.create_user("threadtest", "password123")

    errors = []
    tokens_collected = []
    barrier = threading.Barrier(3, timeout=5)

    def authenticator():
        try:
            barrier.wait()
            for _ in range(100):
                token = auth.authenticate("threadtest", "password123")
                if token:
                    tokens_collected.append(token)
        except Exception as e:
            errors.append(e)

    def validator():
        try:
            barrier.wait()
            for _ in range(100):
                for token in list(tokens_collected):
                    auth.validate_token(token)
        except Exception as e:
            errors.append(e)

    def revoker():
        try:
            barrier.wait()
            for _ in range(100):
                if tokens_collected:
                    auth.revoke_token(tokens_collected[0])
        except Exception as e:
            errors.append(e)

    threads = [
        threading.Thread(target=authenticator, daemon=True),
        threading.Thread(target=validator, daemon=True),
        threading.Thread(target=revoker, daemon=True),
    ]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=10)

    assert not errors, f"Concurrent auth operations raised: {errors}"


def test_auth_manager_concurrent_create_delete_user(server):
    """Concurrent create_user + delete_user should not crash (S3)."""
    auth = server.auth
    errors = []
    barrier = threading.Barrier(2, timeout=5)

    def creator():
        try:
            barrier.wait()
            for i in range(50):
                auth.create_user(f"user-{i}", "pass")
        except Exception as e:
            errors.append(e)

    def deleter():
        try:
            barrier.wait()
            for i in range(50):
                auth.delete_user(f"user-{i}")
        except Exception as e:
            errors.append(e)

    t1 = threading.Thread(target=creator, daemon=True)
    t2 = threading.Thread(target=deleter, daemon=True)
    t1.start()
    t2.start()
    t1.join(timeout=10)
    t2.join(timeout=10)

    assert not errors, f"Concurrent create/delete user raised: {errors}"


# ── S4/S5: Concurrent dict iteration safety ──────────────────────

def test_agents_concurrent_iterate_and_modify(server):
    """Concurrent list + delete of agents should not crash (S5)."""
    errors = []
    barrier = threading.Barrier(2, timeout=5)

    # Pre-populate agents
    for _ in range(20):
        _add_agent(server)

    def lister():
        try:
            barrier.wait()
            server.app.config["TESTING"] = True
            token = server.auth.authenticate("paradigm", server.auth.seeded_password)
            with server.app.test_client() as c:
                for _ in range(50):
                    r = c.get("/agents", headers={"Authorization": f"Bearer {token}"})
                    assert r.status_code == 200
        except Exception as e:
            errors.append(e)

    def deleter():
        try:
            barrier.wait()
            for aid in list(server.agents.keys()):
                server.agents.pop(aid, None)
        except Exception as e:
            errors.append(e)

    t1 = threading.Thread(target=lister, daemon=True)
    t2 = threading.Thread(target=deleter, daemon=True)
    t1.start()
    t2.start()
    t1.join(timeout=10)
    t2.join(timeout=10)

    assert not errors, f"Concurrent agents iterate+modify raised: {errors}"


def test_listeners_concurrent_iterate_and_modify(server):
    """Concurrent list + modify of listeners dict should not crash (S4)."""
    errors = []
    barrier = threading.Barrier(2, timeout=5)

    # Use mock listener objects with to_dict
    class FakeListener:
        def to_dict(self):
            return {"id": "fake", "name": "fake"}

    for i in range(20):
        server.listeners[f"fake-{i}"] = FakeListener()

    def lister():
        try:
            barrier.wait()
            server.app.config["TESTING"] = True
            token = server.auth.authenticate("paradigm", server.auth.seeded_password)
            with server.app.test_client() as c:
                for _ in range(50):
                    r = c.get("/listeners", headers={"Authorization": f"Bearer {token}"})
                    assert r.status_code == 200
        except Exception as e:
            errors.append(e)

    def modifier():
        try:
            barrier.wait()
            for i in range(20):
                server.listeners.pop(f"fake-{i}", None)
            for i in range(20, 40):
                server.listeners[f"fake-{i}"] = FakeListener()
        except Exception as e:
            errors.append(e)

    t1 = threading.Thread(target=lister, daemon=True)
    t2 = threading.Thread(target=modifier, daemon=True)
    t1.start()
    t2.start()
    t1.join(timeout=10)
    t2.join(timeout=10)

    # cleanup
    for key in list(server.listeners.keys()):
        if key.startswith("fake-"):
            del server.listeners[key]

    assert not errors, f"Concurrent listeners iterate+modify raised: {errors}"


# ── TLS certificate pinning ──────────────────────────────────────

def test_create_tls_listener_has_thumbprint(client, server):
    """Creating a TLS listener generates a cert and exposes the thumbprint."""
    r = client.post("/listeners", json={
        "bind_port": 0,
        "callback_host": "10.0.0.1",
        "bind_host": "127.0.0.1",
        "tls": True,
    })
    assert r.status_code == 200
    data = r.get_json()
    assert data["tls"] is True
    assert data["tls_thumbprint"] is not None
    assert len(data["tls_thumbprint"]) == 64  # SHA-256 hex

    lid = data["id"]
    listener = server.listeners[lid]
    assert listener.tls_cert_pem is not None
    assert listener.tls_key_pem is not None
    assert listener.tls_thumbprint == data["tls_thumbprint"]

    listener.stop()
    del server.listeners[lid]


def test_create_http_listener_no_thumbprint(client, server):
    """Creating an HTTP (non-TLS) listener has no cert data."""
    r = client.post("/listeners", json={
        "bind_port": 0,
        "callback_host": "10.0.0.1",
        "bind_host": "127.0.0.1",
    })
    assert r.status_code == 200
    data = r.get_json()
    assert data["tls"] is False
    assert data["tls_thumbprint"] is None

    lid = data["id"]
    listener = server.listeners[lid]
    assert listener.tls_cert_pem is None
    assert listener.tls_key_pem is None

    listener.stop()
    del server.listeners[lid]


def test_tls_listener_persists_cert(client, server):
    """TLS cert/key/thumbprint survives persistence round-trip."""
    r = client.post("/listeners", json={
        "bind_port": 0,
        "callback_host": "10.0.0.1",
        "bind_host": "127.0.0.1",
        "tls": True,
    })
    lid = r.get_json()["id"]
    listener = server.listeners[lid]
    original_thumbprint = listener.tls_thumbprint

    # Check DB has the cert data
    configs = server.db.load_listeners()
    tls_cfg = [c for c in configs if c["id"] == lid][0]
    assert tls_cfg["tls_cert_pem"] is not None
    assert tls_cfg["tls_key_pem"] is not None
    assert tls_cfg["tls_thumbprint"] == original_thumbprint

    listener.stop()
    del server.listeners[lid]


def test_tls_listener_reload_preserves_thumbprint(client, server):
    """A TLS listener reloaded from DB keeps the same thumbprint (no regen)."""
    r = client.post("/listeners", json={
        "bind_port": 0,
        "callback_host": "10.0.0.1",
        "bind_host": "127.0.0.1",
        "tls": True,
    })
    lid = r.get_json()["id"]
    original_thumbprint = server.listeners[lid].tls_thumbprint
    server.listeners[lid].stop()

    # Simulate server restart: create fresh server using same storage
    srv2 = ParadigmServer(
        bind_ip="127.0.0.1",
        bind_port=0,
        tls=False,
        storage_dir=server.storage_dir,
        dist_dir=_REPO_DIST,
    )
    assert lid in srv2.listeners
    assert srv2.listeners[lid].tls_thumbprint == original_thumbprint
    srv2.listeners[lid].stop()
