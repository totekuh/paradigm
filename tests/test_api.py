"""Tests for ParadigmAPI headless client against a live Flask server."""

import time
from threading import Thread

import pytest
import werkzeug.serving

from paradigm.api import ParadigmAPI
from paradigm.utils import now


# ── Fixtures ──────────────────────────────────────────────────────────

@pytest.fixture
def live_server(server):
    """Start a real HTTP server on a random port backed by the server fixture."""
    http_server = werkzeug.serving.make_server("127.0.0.1", 0, server.app)
    port = http_server.socket.getsockname()[1]
    t = Thread(target=http_server.serve_forever, daemon=True)
    t.start()
    yield f"http://127.0.0.1:{port}", server
    http_server.shutdown()


@pytest.fixture
def api(live_server):
    """ParadigmAPI connected to the live test server (authenticated)."""
    url, srv = live_server
    token = srv.auth.authenticate("paradigm", srv.auth.seeded_password)
    client = ParadigmAPI(server_url=url, token=token)
    yield client
    client.stop_polling()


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


# ── Connection ────────────────────────────────────────────────────────

def test_connection_check():
    """Constructor raises on unreachable server."""
    with pytest.raises(ConnectionError):
        ParadigmAPI("http://127.0.0.1:1")


def test_connection_ok(api):
    """Constructor succeeds when server is up."""
    assert api.server_url.startswith("http://")


# ── Agents ────────────────────────────────────────────────────────────

def test_get_agents_empty(api):
    assert api.get_agents() == []


def test_get_agents_populated(api, live_server):
    _, srv = live_server
    _add_agent(srv, hostname="DC01", username="admin")
    agents = api.get_agents()
    assert len(agents) == 1
    assert agents[0]["hostname"] == "DC01"


# ── Jobs ──────────────────────────────────────────────────────────────

def test_enqueue_returns_job(api, live_server):
    _, srv = live_server
    aid = _add_agent(srv)
    job = api.enqueue(aid, "whoami")
    assert job["op"] == "whoami"
    assert job["agent_id"] == aid
    assert "id" in job


def test_enqueue_unknown_agent(api):
    with pytest.raises(Exception):
        api.enqueue("nonexistent", "cmd")


def test_get_job(api, live_server):
    _, srv = live_server
    aid = _add_agent(srv)
    job = api.enqueue(aid, "hostname")
    fetched = api.get_job(job["id"])
    assert fetched["op"] == "hostname"


# ── Cancel jobs ──────────────────────────────────────────────────────

def test_cancel_job_via_api(api, live_server):
    """cancel_job() cancels a pending job and returns status dict."""
    _, srv = live_server
    aid = _add_agent(srv)
    job = api.enqueue(aid, "sleep 30")
    result = api.cancel_job(job["id"])
    assert result["status"] == "cancelled"
    assert result["id"] == job["id"]


def test_cancel_job_not_found_via_api(api):
    """cancel_job() raises HTTPError on nonexistent job."""
    import requests
    with pytest.raises(requests.HTTPError):
        api.cancel_job("nonexistent")


def test_cancel_dispatched_job_via_api(api, live_server):
    """cancel_job() raises HTTPError (409) on a dispatched job."""
    import requests
    _, srv = live_server
    aid = _add_agent(srv)
    job = api.enqueue(aid, "whoami")
    srv.jobs[job["id"]]["status"] = "dispatched"
    with pytest.raises(requests.HTTPError):
        api.cancel_job(job["id"])


def test_cancel_already_cancelled_via_api(api, live_server):
    """cancel_job() raises HTTPError (409) when cancelling an already cancelled job."""
    import requests
    _, srv = live_server
    aid = _add_agent(srv)
    job = api.enqueue(aid, "sleep 30")
    api.cancel_job(job["id"])
    with pytest.raises(requests.HTTPError):
        api.cancel_job(job["id"])


# ── Listeners ─────────────────────────────────────────────────────────

def test_create_delete_listener(api, live_server):
    _, srv = live_server
    info = api.create_listener({
        "bind_port": 0,
        "callback_host": "10.0.0.1",
        "bind_host": "127.0.0.1",
        "callback_port": 9999,
    })
    assert "id" in info
    assert info["callback_host"] == "10.0.0.1"

    # List it
    listeners = api.get_listeners()
    assert any(l["id"] == info["id"] for l in listeners)

    # Delete it
    result = api.delete_listener(info["id"])
    assert result["status"] == "deleted"

    # Verify gone
    listeners = api.get_listeners()
    assert not any(l["id"] == info["id"] for l in listeners)


# ── Resolution helpers ────────────────────────────────────────────────

def test_resolve_agent_by_index(api, live_server):
    _, srv = live_server
    aid = _add_agent(srv)
    # Refresh cache
    api.agents = api.get_agents()
    resolved = api.resolve_agent("1")
    assert resolved == aid


def test_resolve_agent_by_uuid_prefix(api, live_server):
    _, srv = live_server
    aid = _add_agent(srv)
    api.agents = api.get_agents()
    resolved = api.resolve_agent(aid[:8])
    assert resolved == aid


def test_resolve_agent_not_found(api):
    api.agents = []
    assert api.resolve_agent("999") is None
    assert api.resolve_agent("nonexistent") is None


def test_resolve_listener_by_index(api, live_server):
    _, srv = live_server
    info = api.create_listener({
        "bind_port": 0,
        "callback_host": "10.0.0.1",
        "bind_host": "127.0.0.1",
    })
    api.listeners = api.get_listeners()
    resolved = api.resolve_listener("1")
    assert resolved == info["id"]
    # cleanup
    api.delete_listener(info["id"])


def test_resolve_listener_by_uuid_prefix(api, live_server):
    _, srv = live_server
    info = api.create_listener({
        "bind_port": 0,
        "callback_host": "10.0.0.1",
        "bind_host": "127.0.0.1",
    })
    api.listeners = api.get_listeners()
    resolved = api.resolve_listener(info["id"][:8])
    assert resolved == info["id"]
    api.delete_listener(info["id"])


# ── Event callbacks ───────────────────────────────────────────────────

def test_event_callback_agent_new(api, live_server):
    _, srv = live_server
    events = []
    api.on_event(lambda evt, data: events.append((evt, data)))
    api.start_polling()

    # Wait for initial poll to establish baseline
    time.sleep(1.5)

    # Add agent directly on server
    _add_agent(srv, hostname="NEWHOST")

    # Wait for polling to detect it
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        if any(e[0] == "agent_new" for e in events):
            break
        time.sleep(0.3)

    agent_events = [e for e in events if e[0] == "agent_new"]
    assert len(agent_events) >= 1
    assert agent_events[-1][1]["hostname"] == "NEWHOST"


def test_event_callback_job_done(api, live_server):
    _, srv = live_server
    aid = _add_agent(srv)

    events = []
    api.on_event(lambda evt, data: events.append((evt, data)))
    api.start_polling()

    job = api.enqueue(aid, "test-cmd")
    jid = job["id"]

    # Simulate job completion on server
    srv.jobs[jid]["status"] = "completed"
    srv.jobs[jid]["completed_at"] = now()
    srv.results[jid] = {"ok": True, "result": "test-output", "cwd": "", "agent_id": aid}

    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        if any(e[0] == "job_done" for e in events):
            break
        time.sleep(0.3)

    done_events = [e for e in events if e[0] == "job_done"]
    assert len(done_events) >= 1


def test_event_callback_job_cancelled(api, live_server):
    """_poll_jobs emits job_cancelled event when a job is cancelled (Bug S4)."""
    _, srv = live_server
    aid = _add_agent(srv)

    events = []
    api.on_event(lambda evt, data: events.append((evt, data)))
    api.start_polling()

    job = api.enqueue(aid, "cancel-me")
    jid = job["id"]

    # Simulate cancellation on server
    srv.jobs[jid]["status"] = "cancelled"
    srv.jobs[jid]["completed_at"] = now()

    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        if any(e[0] == "job_cancelled" for e in events):
            break
        time.sleep(0.3)

    cancelled_events = [e for e in events if e[0] == "job_cancelled"]
    assert len(cancelled_events) >= 1
    assert cancelled_events[0][1]["id"] == jid


# ── Stager generation ─────────────────────────────────────────────────

def test_get_stager_cmd(api, live_server):
    _, srv = live_server
    info = api.create_listener({
        "bind_port": 0,
        "callback_host": "10.0.0.1",
        "callback_port": 8443,
        "bind_host": "127.0.0.1",
    })
    api.listeners = api.get_listeners()

    cmd = api.get_stager_cmd(info["id"])
    assert cmd is not None
    assert cmd.startswith("powershell -ep bypass -w hidden -enc ")

    stager_info = api.get_stager_info(info["id"])
    assert "10.0.0.1" in stager_info["url"]
    assert "8443" in stager_info["url"]
    assert stager_info["download_cradle"].startswith("IEX")

    api.delete_listener(info["id"])


def test_get_stager_cmd_not_found(api):
    api.listeners = []
    assert api.get_stager_cmd("nonexistent") is None


# ── Status ────────────────────────────────────────────────────────────

def test_get_status(api):
    status = api.get_status()
    assert "agents" in status
    assert "queue" in status
    assert "listeners" in status


# ── Automation: wait_for_agent ────────────────────────────────────────

def test_wait_for_agent_timeout(api):
    """TimeoutError when no agent appears."""
    with pytest.raises(TimeoutError):
        api.wait_for_agent(timeout=1)


def test_wait_for_agent_success(api, live_server):
    _, srv = live_server

    def delayed_add():
        time.sleep(0.5)
        _add_agent(srv, hostname="DELAYED")

    Thread(target=delayed_add, daemon=True).start()
    agent = api.wait_for_agent(timeout=5)
    assert agent["hostname"] == "DELAYED"


# ── Automation: wait_for_job ──────────────────────────────────────────

def test_wait_for_job_timeout(api, live_server):
    _, srv = live_server
    aid = _add_agent(srv)
    job = api.enqueue(aid, "slow-cmd")
    with pytest.raises(TimeoutError):
        api.wait_for_job(job["id"], timeout=1)


def test_wait_for_job_success(api, live_server):
    _, srv = live_server
    aid = _add_agent(srv)
    job = api.enqueue(aid, "fast-cmd")
    jid = job["id"]

    # Simulate completion after a short delay
    def complete():
        time.sleep(0.5)
        srv.jobs[jid]["status"] = "completed"
        srv.jobs[jid]["completed_at"] = now()
        srv.results[jid] = {"ok": True, "result": "done", "cwd": "", "agent_id": aid}

    Thread(target=complete, daemon=True).start()
    result = api.wait_for_job(jid, timeout=5)
    assert result["status"] == "completed"


def test_wait_for_job_cancelled(api, live_server):
    """wait_for_job returns immediately when job is cancelled (Bug S4)."""
    _, srv = live_server
    aid = _add_agent(srv)
    job = api.enqueue(aid, "sleep-cmd")
    jid = job["id"]

    def cancel():
        time.sleep(0.5)
        srv.jobs[jid]["status"] = "cancelled"
        srv.jobs[jid]["completed_at"] = now()

    Thread(target=cancel, daemon=True).start()
    result = api.wait_for_job(jid, timeout=5)
    assert result["status"] == "cancelled"


# ── Automation: exec convenience ──────────────────────────────────────

def test_exec_convenience(api, live_server):
    _, srv = live_server
    aid = _add_agent(srv)

    # Simulate a job-completing agent in background
    def fake_agent():
        while True:
            for jid, job in list(srv.jobs.items()):
                if job["status"] == "pending" and job["agent_id"] == aid:
                    job["status"] = "completed"
                    job["completed_at"] = now()
                    srv.results[jid] = {
                        "ok": True,
                        "result": "fake-output",
                        "cwd": "C:\\",
                        "agent_id": aid,
                    }
            time.sleep(0.2)

    Thread(target=fake_agent, daemon=True).start()

    result = api.exec(aid, "whoami", timeout=5)
    assert result["status"] == "completed"
    assert result["ok"] is True
    assert result["result"] == "fake-output"


# ── Resolve edge cases ───────────────────────────────────────────────

def test_resolve_listener_not_found(api):
    api.listeners = []
    assert api.resolve_listener("99") is None
    assert api.resolve_listener("nonexistent") is None


def test_resolve_agent_digit_out_of_range_fallthrough(api, live_server):
    """All-digit token out of range should fall through to UUID prefix match."""
    _, srv = live_server
    # Create agent whose UUID starts with digits (force it)
    srv.agents["12345678-abcd-0000-0000-000000000000"] = {
        "id": "12345678-abcd-0000-0000-000000000000",
        "hostname": "H", "username": "U", "pid": 1,
        "ip": "127.0.0.1", "first_seen": now(), "last_seen": now(), "cwd": "",
    }
    api.agents = api.get_agents()
    # "12345678" is all digits, int=12345678, way out of index range
    # but should match as UUID prefix
    resolved = api.resolve_agent("12345678")
    assert resolved == "12345678-abcd-0000-0000-000000000000"


# ── Event: agent_removed ─────────────────────────────────────────────

def test_event_callback_agent_removed(api, live_server):
    _, srv = live_server
    aid = _add_agent(srv, hostname="WILLDIE")

    events = []
    api.on_event(lambda evt, data: events.append((evt, data)))
    api.start_polling()

    # Wait for polling to see the agent
    time.sleep(2)

    # Remove agent
    del srv.agents[aid]

    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        if any(e[0] == "agent_removed" for e in events):
            break
        time.sleep(0.3)

    removed = [e for e in events if e[0] == "agent_removed"]
    assert len(removed) >= 1
    assert removed[0][1]["id"] == aid


# ── Event: listener_new / listener_removed ────────────────────────────

def test_event_callback_listener_new(api, live_server):
    _, srv = live_server
    events = []
    api.on_event(lambda evt, data: events.append((evt, data)))
    api.start_polling()

    # Wait for baseline poll
    time.sleep(4)

    info = api.create_listener({
        "bind_port": 0,
        "callback_host": "10.0.0.1",
        "bind_host": "127.0.0.1",
    })

    deadline = time.monotonic() + 8
    while time.monotonic() < deadline:
        if any(e[0] == "listener_new" for e in events):
            break
        time.sleep(0.5)

    assert any(e[0] == "listener_new" for e in events)
    api.delete_listener(info["id"])


# ── Stager: TLS listener ─────────────────────────────────────────────

def test_get_stager_info_tls(api, live_server):
    """get_stager_info with a TLS listener includes tls_prefix."""
    _, srv = live_server
    info = api.create_listener({
        "bind_port": 0,
        "callback_host": "10.0.0.1",
        "callback_port": 9443,
        "bind_host": "127.0.0.1",
        "tls": True,
    })
    api.listeners = api.get_listeners()

    stager = api.get_stager_info(info["id"])
    assert stager is not None
    assert stager["url"].startswith("https://")
    assert len(stager["tls_prefix"]) > 0
    assert "ServerCertificateValidationCallback" in stager["tls_prefix"]
    assert stager["encoded_command"].startswith("powershell -ep bypass -w hidden -enc ")

    api.delete_listener(info["id"])


# ── Stager: cache miss fallback ───────────────────────────────────────

def test_get_stager_info_cache_miss(api, live_server):
    """get_stager_info fetches fresh when listener not in cache."""
    _, srv = live_server
    info = api.create_listener({
        "bind_port": 0,
        "callback_host": "10.0.0.1",
        "bind_host": "127.0.0.1",
    })
    # Don't populate api.listeners — force the cache miss path
    api.listeners = []
    stager = api.get_stager_info(info["id"])
    assert stager is not None
    assert "10.0.0.1" in stager["url"]
    api.delete_listener(info["id"])


# ── Polling idempotency ──────────────────────────────────────────────

def test_start_polling_idempotent(api):
    """Calling start_polling twice doesn't crash or double-start."""
    api.start_polling()
    api.start_polling()  # should be a no-op
    assert api._polling_started is True
    api.stop_polling()


# ── Event callback exception swallowed ────────────────────────────────

def test_emit_swallows_callback_exception(api, live_server):
    """A callback that raises should not break other callbacks."""
    _, srv = live_server

    good_events = []

    def bad_callback(evt, data):
        raise RuntimeError("boom")

    def good_callback(evt, data):
        good_events.append((evt, data))

    api.on_event(bad_callback)
    api.on_event(good_callback)
    api.start_polling()

    time.sleep(1.5)
    _add_agent(srv, hostname="SURVIVES")

    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        if good_events:
            break
        time.sleep(0.3)

    assert len(good_events) >= 1


# ── delete_agent direct test ──────────────────────────────────────────

def test_delete_agent_direct(api, live_server):
    _, srv = live_server
    aid = _add_agent(srv)
    result = api.delete_agent(aid)
    assert result["status"] == "deleted"
    assert aid not in srv.agents


# ── Bug S9: stop_polling + start_polling no duplicate threads ────────

def test_start_stop_start_polling_no_duplicates(api):
    """stop_polling + start_polling cycle doesn't create duplicate threads."""
    api.start_polling()
    assert len(api._poll_threads) == 3
    first_threads = list(api._poll_threads)

    api.stop_polling()
    assert api._polling_started is False
    assert api._poll_threads == []
    # Old threads should have stopped
    for t in first_threads:
        assert not t.is_alive()

    # Start again — should create exactly 3 new threads
    api.start_polling()
    assert api._polling_started is True
    assert len(api._poll_threads) == 3
    # Threads should be different objects
    for t in api._poll_threads:
        assert t not in first_threads
        assert t.is_alive()


# ── S1: on_event + _emit thread safety ──────────────────────────────

def test_on_event_concurrent_with_emit(api, live_server):
    """Registering callbacks while _emit is running should not crash (S1)."""
    _, srv = live_server
    import threading

    results = []
    errors = []
    barrier = threading.Barrier(2, timeout=5)

    def register_callbacks():
        """Register many callbacks concurrently."""
        try:
            barrier.wait()
            for i in range(100):
                api.on_event(lambda evt, data, _i=i: results.append(_i))
        except Exception as e:
            errors.append(e)

    def emit_events():
        """Emit events concurrently."""
        try:
            barrier.wait()
            for _ in range(100):
                api._emit("test_event", {"test": True})
        except Exception as e:
            errors.append(e)

    t1 = Thread(target=register_callbacks, daemon=True)
    t2 = Thread(target=emit_events, daemon=True)
    t1.start()
    t2.start()
    t1.join(timeout=5)
    t2.join(timeout=5)

    assert not errors, f"Concurrent on_event/emit raised: {errors}"
