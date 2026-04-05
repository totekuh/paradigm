import os
from pathlib import Path

import pytest
from collections import deque
from uuid import uuid4

from paradigm.server import ParadigmServer
from paradigm.server.listeners import Listener

_REPO_DIST = str(Path(__file__).resolve().parent.parent / "client" / "dist")


@pytest.fixture
def server(tmp_path):
    """Create a ParadigmServer instance for testing."""
    storage = str(tmp_path / "uploads")
    os.makedirs(storage, exist_ok=True)
    srv = ParadigmServer(
        bind_ip="127.0.0.1",
        bind_port=0,
        tls=False,
        storage_dir=storage,
        dist_dir=_REPO_DIST,
    )
    return srv


class _AuthClient:
    """Wraps Flask test client to inject auth header on every request."""

    def __init__(self, test_client, token):
        self._client = test_client
        self._token = token

    def _inject(self, kwargs):
        headers = dict(kwargs.pop("headers", None) or {})
        headers.setdefault("Authorization", f"Bearer {self._token}")
        kwargs["headers"] = headers
        return kwargs

    def get(self, *a, **kw):
        return self._client.get(*a, **self._inject(kw))

    def post(self, *a, **kw):
        return self._client.post(*a, **self._inject(kw))

    def delete(self, *a, **kw):
        return self._client.delete(*a, **self._inject(kw))

    def put(self, *a, **kw):
        return self._client.put(*a, **self._inject(kw))

    def patch(self, *a, **kw):
        return self._client.patch(*a, **self._inject(kw))


@pytest.fixture
def client(server):
    """Flask test client backed by the server fixture, auto-authenticated."""
    server.app.config["TESTING"] = True
    token = server.auth.authenticate("paradigm", server.auth.seeded_password)
    with server.app.test_client() as c:
        yield _AuthClient(c, token)


@pytest.fixture
def socketio_client(server):
    """Flask-SocketIO test client for testing WebSocket events."""
    from flask_socketio import SocketIOTestClient
    server.app.config["TESTING"] = True
    token = server.auth.authenticate("paradigm", server.auth.seeded_password)
    return SocketIOTestClient(server.app, server.socketio, auth={"token": token})


@pytest.fixture
def listener(server):
    """Create a Listener that shares state with the server fixture (not started)."""
    lsnr = Listener(
        listener_id=str(uuid4()),
        name="test-listener",
        bind_host="127.0.0.1",
        bind_port=0,
        callback_host="10.0.0.1",
        callback_port=8443,
        tls=False,
        storage_dir=server.storage_dir,
        agents=server.agents,
        jobs=server.jobs,
        queue=server.queue,
        results=server.results,
        db=server.db,
    )
    return lsnr


@pytest.fixture
def listener_with_socketio(server):
    """Create a Listener with socketio that shares state with the server fixture (not started)."""
    lsnr = Listener(
        listener_id=str(uuid4()),
        name="test-listener-sio",
        bind_host="127.0.0.1",
        bind_port=0,
        callback_host="10.0.0.1",
        callback_port=8443,
        tls=False,
        storage_dir=server.storage_dir,
        agents=server.agents,
        jobs=server.jobs,
        queue=server.queue,
        results=server.results,
        socketio=server.socketio,
        db=server.db,
    )
    return lsnr


@pytest.fixture
def listener_client(listener):
    """Flask test client for the listener fixture."""
    listener.app.config["TESTING"] = True
    with listener.app.test_client() as c:
        yield c


