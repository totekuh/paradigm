import os
from pathlib import Path

import pytest

from paradigm.server.auth import AuthManager
from paradigm.server.db import ParadigmDB
from paradigm.server import ParadigmServer

_REPO_DIST = str(Path(__file__).resolve().parent.parent / "client" / "dist")


# ── AuthManager unit tests ──────────────────────────────────────────


def _make_db(tmp_path):
    return ParadigmDB(str(tmp_path / "paradigm.db"))


class TestAuthManager:
    def test_default_user_seeded(self, tmp_path):
        db = _make_db(tmp_path)
        auth = AuthManager(db)
        # Default user should exist with a random password
        assert auth.seeded_password is not None
        assert isinstance(auth.seeded_password, str)
        assert len(auth.seeded_password) > 0
        assert auth.authenticate("paradigm", auth.seeded_password) is not None

    def test_default_user_not_overwritten(self, tmp_path):
        db = _make_db(tmp_path)
        auth1 = AuthManager(db)
        auth1.update_user("paradigm", "custom")
        # Reload — should NOT reset to default since users exist
        auth2 = AuthManager(db)
        assert auth2.seeded_password is None
        assert auth2.authenticate("paradigm", "custom") is not None

    def test_seeded_password_is_random(self, tmp_path):
        db1 = ParadigmDB(str(tmp_path / "a.db"))
        db2 = ParadigmDB(str(tmp_path / "b.db"))
        auth1 = AuthManager(db1)
        auth2 = AuthManager(db2)
        assert auth1.seeded_password != auth2.seeded_password

    def test_create_user(self, tmp_path):
        db = _make_db(tmp_path)
        auth = AuthManager(db)
        assert auth.create_user("op1", "pass123")

    def test_create_duplicate_user(self, tmp_path):
        db = _make_db(tmp_path)
        auth = AuthManager(db)
        assert auth.create_user("op1", "pass123")
        assert not auth.create_user("op1", "different")

    def test_authenticate_success(self, tmp_path):
        db = _make_db(tmp_path)
        auth = AuthManager(db)
        auth.create_user("op1", "pass123")
        token = auth.authenticate("op1", "pass123")
        assert token is not None
        assert isinstance(token, str)
        assert len(token) == 64  # secrets.token_hex(32)

    def test_authenticate_wrong_password(self, tmp_path):
        db = _make_db(tmp_path)
        auth = AuthManager(db)
        auth.create_user("op1", "pass123")
        assert auth.authenticate("op1", "wrong") is None

    def test_authenticate_unknown_user(self, tmp_path):
        db = _make_db(tmp_path)
        auth = AuthManager(db)
        assert auth.authenticate("ghost", "pass") is None

    def test_validate_token(self, tmp_path):
        db = _make_db(tmp_path)
        auth = AuthManager(db)
        auth.create_user("op1", "pass123")
        token = auth.authenticate("op1", "pass123")
        assert auth.validate_token(token) == "op1"

    def test_validate_invalid_token(self, tmp_path):
        db = _make_db(tmp_path)
        auth = AuthManager(db)
        assert auth.validate_token("bogus") is None

    def test_revoke_token(self, tmp_path):
        db = _make_db(tmp_path)
        auth = AuthManager(db)
        auth.create_user("op1", "pass123")
        token = auth.authenticate("op1", "pass123")
        auth.revoke_token(token)
        assert auth.validate_token(token) is None

    def test_revoke_nonexistent_token(self, tmp_path):
        db = _make_db(tmp_path)
        auth = AuthManager(db)
        auth.revoke_token("nope")  # should not raise

    def test_users_db_persistence(self, tmp_path):
        db_path = str(tmp_path / "paradigm.db")
        db1 = ParadigmDB(db_path)
        auth1 = AuthManager(db1)
        auth1.create_user("op1", "pass123")
        db1.close()

        # Reload from same db file
        db2 = ParadigmDB(db_path)
        auth2 = AuthManager(db2)
        token = auth2.authenticate("op1", "pass123")
        assert token is not None

    def test_multiple_users(self, tmp_path):
        db = _make_db(tmp_path)
        auth = AuthManager(db)
        auth.create_user("alice", "pass1")
        auth.create_user("bob", "pass2")
        assert auth.authenticate("alice", "pass1") is not None
        assert auth.authenticate("bob", "pass2") is not None
        assert auth.authenticate("alice", "pass2") is None

    def test_multiple_tokens_per_user(self, tmp_path):
        db = _make_db(tmp_path)
        auth = AuthManager(db)
        auth.create_user("op1", "pass123")
        t1 = auth.authenticate("op1", "pass123")
        t2 = auth.authenticate("op1", "pass123")
        assert t1 != t2
        assert auth.validate_token(t1) == "op1"
        assert auth.validate_token(t2) == "op1"

    def test_update_user(self, tmp_path):
        db = _make_db(tmp_path)
        auth = AuthManager(db)
        auth.create_user("op1", "oldpass")
        assert auth.update_user("op1", "newpass")
        # Old password should fail
        assert auth.authenticate("op1", "oldpass") is None
        # New password should work
        assert auth.authenticate("op1", "newpass") is not None

    def test_update_nonexistent_user(self, tmp_path):
        db = _make_db(tmp_path)
        auth = AuthManager(db)
        assert not auth.update_user("ghost", "pass")

    def test_delete_user(self, tmp_path):
        db = _make_db(tmp_path)
        auth = AuthManager(db)
        auth.create_user("op1", "pass123")
        assert auth.delete_user("op1")
        assert auth.authenticate("op1", "pass123") is None

    def test_delete_nonexistent_user(self, tmp_path):
        db = _make_db(tmp_path)
        auth = AuthManager(db)
        assert not auth.delete_user("ghost")

    def test_delete_user_persistence(self, tmp_path):
        db_path = str(tmp_path / "paradigm.db")
        db1 = ParadigmDB(db_path)
        auth1 = AuthManager(db1)
        auth1.create_user("op1", "pass123")
        auth1.delete_user("op1")
        db1.close()

        # Reload from db — op1 should be gone (default user still exists)
        db2 = ParadigmDB(db_path)
        auth2 = AuthManager(db2)
        assert auth2.authenticate("op1", "pass123") is None


# ── HTTP route integration tests ────────────────────────────────────


@pytest.fixture
def auth_server(tmp_path):
    """Server with a user created (auth enabled)."""
    storage = str(tmp_path / "uploads")
    os.makedirs(storage, exist_ok=True)
    srv = ParadigmServer(
        bind_ip="127.0.0.1",
        bind_port=0,
        tls=False,
        storage_dir=storage,
        dist_dir=_REPO_DIST,
    )
    srv.auth.create_user("operator", "secret")
    return srv


@pytest.fixture
def auth_client(auth_server):
    auth_server.app.config["TESTING"] = True
    with auth_server.app.test_client() as c:
        yield c


@pytest.fixture
def auth_token(auth_server):
    return auth_server.auth.authenticate("operator", "secret")


class TestAuthRoutes:
    def test_login_success(self, auth_client):
        r = auth_client.post("/auth/login", json={"username": "operator", "password": "secret"})
        assert r.status_code == 200
        data = r.get_json()
        assert "token" in data
        assert data["username"] == "operator"

    def test_login_wrong_password(self, auth_client):
        r = auth_client.post("/auth/login", json={"username": "operator", "password": "wrong"})
        assert r.status_code == 401

    def test_login_missing_fields(self, auth_client):
        r = auth_client.post("/auth/login", json={"username": "operator"})
        assert r.status_code == 400

    def test_login_unknown_user(self, auth_client):
        r = auth_client.post("/auth/login", json={"username": "ghost", "password": "x"})
        assert r.status_code == 401

    def test_verify_valid(self, auth_client, auth_token):
        r = auth_client.get("/auth/verify", headers={"Authorization": f"Bearer {auth_token}"})
        assert r.status_code == 200
        data = r.get_json()
        assert data["valid"] is True
        assert data["username"] == "operator"

    def test_verify_invalid(self, auth_client):
        r = auth_client.get("/auth/verify", headers={"Authorization": "Bearer badtoken"})
        assert r.status_code == 200
        data = r.get_json()
        assert data["valid"] is False

    def test_verify_no_header(self, auth_client):
        r = auth_client.get("/auth/verify")
        assert r.status_code == 200
        data = r.get_json()
        assert data["valid"] is False


class TestProtectedRoutes:
    def test_protected_route_without_token(self, auth_client):
        r = auth_client.get("/agents")
        assert r.status_code == 401

    def test_protected_route_with_invalid_token(self, auth_client):
        r = auth_client.get("/agents", headers={"Authorization": "Bearer invalid"})
        assert r.status_code == 401

    def test_protected_route_with_token(self, auth_client, auth_token):
        r = auth_client.get("/agents", headers={"Authorization": f"Bearer {auth_token}"})
        assert r.status_code == 200

    def test_status_protected(self, auth_client, auth_token):
        r = auth_client.get("/status")
        assert r.status_code == 401
        r = auth_client.get("/status", headers={"Authorization": f"Bearer {auth_token}"})
        assert r.status_code == 200

    def test_jobs_protected(self, auth_client, auth_token):
        r = auth_client.post("/jobs", json={"agent_id": "x", "op": "whoami"})
        assert r.status_code == 401

    def test_listeners_protected(self, auth_client, auth_token):
        r = auth_client.get("/listeners")
        assert r.status_code == 401
        r = auth_client.get("/listeners", headers={"Authorization": f"Bearer {auth_token}"})
        assert r.status_code == 200


class TestDefaultCredentials:
    """Default credentials (random seeded password) work on first run."""

    def test_default_login_works(self, server):
        server.app.config["TESTING"] = True
        password = server.auth.seeded_password
        assert password is not None
        with server.app.test_client() as c:
            r = c.post("/auth/login", json={"username": "paradigm", "password": password})
            assert r.status_code == 200
            token = r.get_json()["token"]
            r = c.get("/agents", headers={"Authorization": f"Bearer {token}"})
            assert r.status_code == 200

    def test_unauthenticated_denied(self, server):
        server.app.config["TESTING"] = True
        with server.app.test_client() as c:
            r = c.get("/agents")
            assert r.status_code == 401
            r = c.get("/status")
            assert r.status_code == 401
            r = c.get("/listeners")
            assert r.status_code == 401
