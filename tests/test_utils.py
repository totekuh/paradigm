"""Tests for utility functions."""
from datetime import datetime, timezone, timedelta

from paradigm.utils import now, pretty_time


# ── now ────────────────────────────────────────────────────────────

def test_now_returns_z_suffix():
    result = now()
    assert result.endswith("Z")
    assert "+" not in result


def test_now_is_valid_iso():
    result = now()
    dt = datetime.fromisoformat(result.replace("Z", "+00:00"))
    assert dt.tzinfo is not None


# ── pretty_time ─────────────────────────────────────────────────────

def test_pretty_time_seconds():
    ts = (datetime.now(timezone.utc) - timedelta(seconds=30)).isoformat()
    result = pretty_time(ts)
    assert result.endswith("s ago")


def test_pretty_time_minutes():
    ts = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
    result = pretty_time(ts)
    assert result.endswith("m ago")


def test_pretty_time_hours():
    ts = (datetime.now(timezone.utc) - timedelta(hours=3)).isoformat()
    result = pretty_time(ts)
    assert result.endswith("h ago")


def test_pretty_time_old_date():
    ts = "2020-01-01T00:00:00+00:00"
    result = pretty_time(ts)
    assert "2020" in result
    assert "UTC" in result


def test_pretty_time_invalid():
    result = pretty_time("not-a-date")
    assert result == "not-a-date"


def test_pretty_time_z_suffix():
    """Timestamps ending in Z (our server format) must parse correctly."""
    ts = (datetime.now(timezone.utc) - timedelta(seconds=10)).strftime("%Y-%m-%dT%H:%M:%S") + "Z"
    result = pretty_time(ts)
    assert result.endswith("s ago")
