#!/usr/bin/env python3

from datetime import datetime, timezone


def now() -> str:
    """Return current UTC time in ISO-8601 format."""
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def pretty_time(iso_str):
    try:
        dt = datetime.fromisoformat(iso_str.replace("Z", "+00:00"))
    except Exception:
        return iso_str  # fallback
    now = datetime.now(timezone.utc)
    diff = (now - dt).total_seconds()

    if diff < 60:
        return f"{int(diff)}s ago"
    elif diff < 3600:
        return f"{int(diff // 60)}m ago"
    elif diff < 86400:
        return f"{int(diff // 3600)}h ago"
    else:
        return dt.strftime("%Y-%m-%d %H:%M:%S UTC")
