"""Tests for static file serving and SPA routing."""
import os

import pytest


# ── Index route ───────────────────────────────────────────────────────

def test_index_returns_html(client):
    """GET / returns index.html with 200."""
    r = client.get("/")
    assert r.status_code == 200
    assert b"<html" in r.data.lower() or b"<!doctype" in r.data.lower()


def test_index_content_type(client):
    """GET / serves text/html."""
    r = client.get("/")
    assert "text/html" in r.content_type


# ── SPA fallback ──────────────────────────────────────────────────────

def test_spa_fallback_returns_index(client):
    """Unknown paths fall back to index.html for SPA routing."""
    r = client.get("/some/nonexistent/route")
    assert r.status_code == 200
    assert b"<html" in r.data.lower() or b"<!doctype" in r.data.lower()


# ── Static assets ─────────────────────────────────────────────────────

def test_static_asset_served(client, server):
    """Real files in dist/ are served directly."""
    assets_dir = server.dist_dir / "assets"
    if not assets_dir.is_dir():
        pytest.skip("No assets/ dir in client/dist/")
    files = list(assets_dir.iterdir())
    if not files:
        pytest.skip("No files in assets/")
    fname = files[0].name
    r = client.get(f"/assets/{fname}")
    assert r.status_code == 200
    assert len(r.data) > 0


# ── Auth not required for static routes ───────────────────────────────

def test_static_routes_no_auth_required(server):
    """Static file routes should not require authentication."""
    server.app.config["TESTING"] = True
    with server.app.test_client() as c:
        # No auth header — should still get 200 for static files
        r = c.get("/")
        assert r.status_code == 200

        r = c.get("/some/spa/route")
        assert r.status_code == 200


def test_api_routes_still_require_auth(server):
    """API routes still require authentication even with static serving."""
    server.app.config["TESTING"] = True
    with server.app.test_client() as c:
        # No auth header — API should return 401
        r = c.get("/agents")
        assert r.status_code == 401

        r = c.get("/status")
        assert r.status_code == 401

        r = c.get("/listeners")
        assert r.status_code == 401

        r = c.post("/jobs", json={"agent_id": "x", "op": "y"})
        assert r.status_code == 401


# ── dist/ requirement ─────────────────────────────────────────────────

def test_dist_dir_required(tmp_path, monkeypatch):
    """Server refuses to start if no dist/ found."""
    import paradigm.server.app as srv_mod
    monkeypatch.setattr(srv_mod, "_DEFAULT_DIST_DIR", tmp_path / "nope")
    monkeypatch.setattr(srv_mod, "_REPO_DIST_DIR", tmp_path / "nope2")

    with pytest.raises(SystemExit):
        from paradigm.server import ParadigmServer
        storage = str(tmp_path / "uploads")
        os.makedirs(storage, exist_ok=True)
        ParadigmServer(
            bind_ip="127.0.0.1",
            bind_port=0,
            tls=False,
            storage_dir=storage,
        )


def test_dist_dir_explicit_override(tmp_path):
    """dist_dir constructor param overrides search paths."""
    from paradigm.server import ParadigmServer
    # Create a fake dist dir with a minimal index.html
    fake_dist = tmp_path / "custom_dist"
    fake_dist.mkdir()
    (fake_dist / "index.html").write_text("<html></html>")

    storage = str(tmp_path / "uploads")
    os.makedirs(storage, exist_ok=True)
    srv = ParadigmServer(
        bind_ip="127.0.0.1",
        bind_port=0,
        tls=False,
        storage_dir=storage,
        dist_dir=str(fake_dist),
    )
    assert srv.dist_dir == fake_dist

    # Verify it actually serves from the custom dir
    srv.app.config["TESTING"] = True
    with srv.app.test_client() as c:
        r = c.get("/")
        assert r.status_code == 200
        assert b"<html>" in r.data.lower()
