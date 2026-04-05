"""Tests for SocketIO event emissions."""

import pytest
from paradigm.utils import now


def _add_agent(server, hostname="H", username="U", pid=1, ip="127.0.0.1"):
    from uuid import uuid4
    aid = str(uuid4())
    server.agents[aid] = {
        "id": aid,
        "hostname": hostname,
        "username": username,
        "pid": pid,
        "ip": ip,
        "first_seen": now(),
        "last_seen": now(),
        "cwd": "",
    }
    return aid


# ── Agent events ─────────────────────────────────────────────────────

def test_agent_removed_event(client, server, socketio_client):
    """DELETE /agents/<id> emits agent_removed event."""
    aid = _add_agent(server, hostname="DOOMED")
    client.delete(f"/agents/{aid}")
    received = socketio_client.get_received()
    agent_events = [e for e in received if e["name"] == "agent_removed"]
    assert len(agent_events) == 1
    assert agent_events[0]["args"][0]["id"] == aid
    assert agent_events[0]["args"][0]["hostname"] == "DOOMED"


# ── Job events ───────────────────────────────────────────────────────

def test_job_queued_event(client, server, socketio_client):
    """POST /jobs emits job_queued event."""
    aid = _add_agent(server)
    client.post("/jobs", json={"agent_id": aid, "op": "hostname"})
    received = socketio_client.get_received()
    job_events = [e for e in received if e["name"] == "job_queued"]
    assert len(job_events) == 1
    assert job_events[0]["args"][0]["op"] == "hostname"
    assert job_events[0]["args"][0]["agent_id"] == aid


def test_job_cancelled_event(client, server, socketio_client):
    """DELETE /jobs/<id> emits job_cancelled event."""
    aid = _add_agent(server)
    jid = server.enqueue("sleep 30", aid)
    # Clear events from enqueue
    socketio_client.get_received()

    client.delete(f"/jobs/{jid}")
    received = socketio_client.get_received()
    cancel_events = [e for e in received if e["name"] == "job_cancelled"]
    assert len(cancel_events) == 1
    assert cancel_events[0]["args"][0]["id"] == jid
    assert cancel_events[0]["args"][0]["status"] == "cancelled"


# ── Listener events ─────────────────────────────────────────────────

def test_listener_new_event(client, server, socketio_client):
    """POST /listeners emits listener_new event."""
    r = client.post("/listeners", json={
        "bind_port": 0,
        "callback_host": "10.0.0.1",
        "bind_host": "127.0.0.1",
    })
    lid = r.get_json()["id"]
    received = socketio_client.get_received()
    listener_events = [e for e in received if e["name"] == "listener_new"]
    assert len(listener_events) == 1
    assert listener_events[0]["args"][0]["id"] == lid
    # cleanup
    server.listeners[lid].stop()
    del server.listeners[lid]


def test_listener_removed_event(client, server, socketio_client):
    """DELETE /listeners/<id> emits listener_removed event."""
    r = client.post("/listeners", json={
        "bind_port": 0,
        "callback_host": "10.0.0.1",
        "bind_host": "127.0.0.1",
    })
    lid = r.get_json()["id"]
    # Clear events from creation
    socketio_client.get_received()

    client.delete(f"/listeners/{lid}")
    received = socketio_client.get_received()
    removed_events = [e for e in received if e["name"] == "listener_removed"]
    assert len(removed_events) == 1
    assert removed_events[0]["args"][0]["id"] == lid


# ── Listener agent events (with socketio) ────────────────────────────

def test_agent_new_event_from_listener(server, listener_with_socketio, socketio_client):
    """Agent registration via listener emits agent_new event."""
    listener_with_socketio.app.config["TESTING"] = True
    with listener_with_socketio.app.test_client() as lc:
        lc.post("/register", json={"hostname": "NEWPC", "username": "user1", "pid": 42})
    received = socketio_client.get_received()
    agent_events = [e for e in received if e["name"] == "agent_new"]
    assert len(agent_events) == 1
    assert agent_events[0]["args"][0]["hostname"] == "NEWPC"


def test_agent_checkin_event_from_listener(server, listener_with_socketio, socketio_client):
    """Agent checkin via listener emits agent_checkin event."""
    listener_with_socketio.app.config["TESTING"] = True
    with listener_with_socketio.app.test_client() as lc:
        aid = lc.post("/register", json={"hostname": "H", "username": "U", "pid": 1}).get_json()["id"]
        # Clear registration events
        socketio_client.get_received()

        lc.post("/checkin", json={"id": aid, "cwd": "C:\\Users"})

    received = socketio_client.get_received()
    checkin_events = [e for e in received if e["name"] == "agent_checkin"]
    assert len(checkin_events) == 1
    assert checkin_events[0]["args"][0]["id"] == aid


# ── Chat events ──────────────────────────────────────────────────────

def test_chat_message_event(client, server, socketio_client):
    """POST /chat emits chat_message event."""
    # Clear any prior events
    socketio_client.get_received()

    client.post("/chat", json={"message": "hello team"})
    received = socketio_client.get_received()
    chat_events = [e for e in received if e["name"] == "chat_message"]
    assert len(chat_events) == 1
    assert chat_events[0]["args"][0]["message"] == "hello team"
    assert chat_events[0]["args"][0]["username"] == "paradigm"


# ── Listener agent events (with socketio) ────────────────────────────

def test_job_done_event_from_listener(server, listener_with_socketio, socketio_client):
    """Job result via listener emits job_done event."""
    listener_with_socketio.app.config["TESTING"] = True
    with listener_with_socketio.app.test_client() as lc:
        aid = lc.post("/register", json={"hostname": "H", "username": "U", "pid": 1}).get_json()["id"]
        jid = server.enqueue("whoami", aid)
        # Dispatch the job
        lc.get(f"/inwards?id={aid}")
        # Clear prior events
        socketio_client.get_received()

        lc.post("/outwards", json={"id": jid, "ok": True, "result": "admin", "cwd": "C:\\"})

    received = socketio_client.get_received()
    done_events = [e for e in received if e["name"] == "job_done"]
    assert len(done_events) == 1
    assert done_events[0]["args"][0]["result"] == "admin"
    assert done_events[0]["args"][0]["status"] == "completed"
