#!/usr/bin/env python3
"""SQLite persistence layer for Paradigm.

Write-through pattern: in-memory dicts for runtime, SQLite for persistence.
Writes go to both; reads from memory. SQLite loaded into memory on startup.
"""

import json
import sqlite3
import threading


class ParadigmDB:
    """Thin SQLite wrapper for all persistent state.

    If *db_path* is ``None`` every method is a silent no-op, which keeps
    test fixtures that don't care about persistence working unchanged.

    All writes are serialised through ``_lock`` so the single shared
    connection is safe across Flask request threads and listener threads.
    """

    def __init__(self, db_path: str | None):
        self._conn: sqlite3.Connection | None = None
        self._lock = threading.Lock()
        if db_path is None:
            return
        self._conn = sqlite3.connect(db_path, check_same_thread=False)
        self._conn.execute("PRAGMA journal_mode=WAL")
        self._conn.row_factory = sqlite3.Row
        self._init_tables()

    def _init_tables(self):
        c = self._conn
        c.execute("""
            CREATE TABLE IF NOT EXISTS users (
                username TEXT PRIMARY KEY,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
        """)
        c.execute("""
            CREATE TABLE IF NOT EXISTS listeners (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                type TEXT NOT NULL DEFAULT 'http',
                config TEXT NOT NULL
            )
        """)
        c.execute("""
            CREATE TABLE IF NOT EXISTS jobs (
                id TEXT PRIMARY KEY,
                op TEXT NOT NULL,
                agent_id TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending',
                created_at TEXT NOT NULL,
                dispatched_at TEXT,
                completed_at TEXT,
                ok INTEGER,
                result TEXT,
                cwd TEXT
            )
        """)
        c.execute("""
            CREATE TABLE IF NOT EXISTS chat_messages (
                id TEXT PRIMARY KEY,
                username TEXT NOT NULL,
                message TEXT NOT NULL,
                timestamp TEXT NOT NULL
            )
        """)
        c.commit()

    def close(self):
        if self._conn:
            self._conn.close()
            self._conn = None

    # ── Users ──

    def load_users(self) -> dict[str, dict]:
        if not self._conn:
            return {}
        with self._lock:
            rows = self._conn.execute("SELECT username, password_hash, created_at FROM users").fetchall()
        return {
            r["username"]: {"password_hash": r["password_hash"], "created_at": r["created_at"]}
            for r in rows
        }

    def save_user(self, username: str, password_hash: str, created_at: str):
        if not self._conn:
            return
        with self._lock:
            self._conn.execute(
                "INSERT OR REPLACE INTO users (username, password_hash, created_at) VALUES (?, ?, ?)",
                (username, password_hash, created_at),
            )
            self._conn.commit()

    def delete_user(self, username: str):
        if not self._conn:
            return
        with self._lock:
            self._conn.execute("DELETE FROM users WHERE username = ?", (username,))
            self._conn.commit()

    # ── Listeners ──

    def load_listeners(self) -> list[dict]:
        if not self._conn:
            return []
        with self._lock:
            rows = self._conn.execute("SELECT id, name, type, config FROM listeners").fetchall()
        result = []
        for r in rows:
            cfg = json.loads(r["config"])
            cfg["id"] = r["id"]
            cfg["name"] = r["name"]
            cfg["type"] = r["type"]
            result.append(cfg)
        return result

    def save_listener(self, lid: str, name: str, ltype: str, config_dict: dict):
        if not self._conn:
            return
        with self._lock:
            self._conn.execute(
                "INSERT OR REPLACE INTO listeners (id, name, type, config) VALUES (?, ?, ?, ?)",
                (lid, name, ltype, json.dumps(config_dict)),
            )
            self._conn.commit()

    def delete_listener(self, lid: str):
        if not self._conn:
            return
        with self._lock:
            self._conn.execute("DELETE FROM listeners WHERE id = ?", (lid,))
            self._conn.commit()

    # ── Jobs ──

    def load_jobs(self) -> dict[str, dict]:
        if not self._conn:
            return {}
        with self._lock:
            rows = self._conn.execute(
                "SELECT id, op, agent_id, status, created_at, dispatched_at, completed_at FROM jobs ORDER BY created_at ASC"
            ).fetchall()
        return {
            r["id"]: {
                "id": r["id"],
                "op": r["op"],
                "agent_id": r["agent_id"],
                "status": r["status"],
                "created_at": r["created_at"],
                "dispatched_at": r["dispatched_at"],
                "completed_at": r["completed_at"],
            }
            for r in rows
        }

    def save_job(self, job: dict):
        if not self._conn:
            return
        with self._lock:
            self._conn.execute(
                """INSERT OR REPLACE INTO jobs
                   (id, op, agent_id, status, created_at, dispatched_at, completed_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (
                    job["id"],
                    job["op"],
                    job["agent_id"],
                    job["status"],
                    job["created_at"],
                    job.get("dispatched_at"),
                    job.get("completed_at"),
                ),
            )
            self._conn.commit()

    def load_results(self) -> dict[str, dict]:
        if not self._conn:
            return {}
        with self._lock:
            rows = self._conn.execute(
                "SELECT id, ok, result, cwd, agent_id FROM jobs WHERE ok IS NOT NULL"
            ).fetchall()
        return {
            r["id"]: {
                "ok": bool(r["ok"]),
                "result": r["result"] or "",
                "cwd": r["cwd"] or "",
                "agent_id": r["agent_id"],
            }
            for r in rows
        }

    def purge_old_jobs(self, keep: int = 10000):
        """Delete the oldest terminal jobs beyond the keep limit."""
        if not self._conn:
            return
        with self._lock:
            self._conn.execute("""
                DELETE FROM jobs WHERE id IN (
                    SELECT id FROM jobs
                    WHERE status IN ('completed', 'failed', 'cancelled')
                    ORDER BY completed_at DESC
                    LIMIT -1 OFFSET ?
                )
            """, (keep,))
            self._conn.commit()

    def save_result(self, jid: str, ok: bool, result: str, cwd: str):
        if not self._conn:
            return
        with self._lock:
            self._conn.execute(
                "UPDATE jobs SET ok = ?, result = ?, cwd = ? WHERE id = ?",
                (1 if ok else 0, result, cwd, jid),
            )
            self._conn.commit()

    # ── Chat ──

    def load_chat(self) -> list[dict]:
        if not self._conn:
            return []
        with self._lock:
            rows = self._conn.execute(
                "SELECT id, username, message, timestamp FROM chat_messages ORDER BY rowid DESC LIMIT 500"
            ).fetchall()
        return [
            {"id": r["id"], "username": r["username"], "message": r["message"], "timestamp": r["timestamp"]}
            for r in reversed(rows)
        ]

    def save_chat(self, msg: dict):
        if not self._conn:
            return
        with self._lock:
            self._conn.execute(
                "INSERT INTO chat_messages (id, username, message, timestamp) VALUES (?, ?, ?, ?)",
                (msg["id"], msg["username"], msg["message"], msg["timestamp"]),
            )
            self._conn.commit()

    def trim_chat(self):
        if not self._conn:
            return
        with self._lock:
            self._conn.execute("""
                DELETE FROM chat_messages WHERE rowid NOT IN (
                    SELECT rowid FROM chat_messages ORDER BY rowid DESC LIMIT 500
                )
            """)
            self._conn.commit()
