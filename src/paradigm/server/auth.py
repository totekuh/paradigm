#!/usr/bin/env python3
"""Operator authentication: user management, password hashing, token-based sessions."""

import secrets
import threading

from werkzeug.security import generate_password_hash, check_password_hash

from paradigm.utils import now


class AuthManager:
    """Manages operator accounts and bearer tokens.

    Backed by a ``ParadigmDB`` instance for persistence.  When db is None
    (tests), state is purely in-memory.
    """

    def __init__(self, db):
        self._db = db
        self._lock = threading.Lock()
        self._users: dict[str, dict] = {}   # username -> {"password_hash": ..., "created_at": ...}
        self._tokens: dict[str, str] = {}   # token -> username
        self.seeded_password: str | None = None
        self._load_users()
        self._ensure_default_user()

    def _load_users(self):
        if self._db is None:
            return
        self._users = self._db.load_users()

    def _ensure_default_user(self):
        """Seed default account with random password if no users exist."""
        if not self._users:
            password = secrets.token_urlsafe(16)
            rec = {
                "password_hash": generate_password_hash(password),
                "created_at": now(),
            }
            self._users["paradigm"] = rec
            if self._db is not None:
                self._db.save_user("paradigm", rec["password_hash"], rec["created_at"])
            self.seeded_password = password

    def create_user(self, username: str, password: str) -> bool:
        """Create a new operator account. Returns False if username already taken."""
        with self._lock:
            if username in self._users:
                return False
            rec = {
                "password_hash": generate_password_hash(password),
                "created_at": now(),
            }
            self._users[username] = rec
        if self._db is not None:
            self._db.save_user(username, rec["password_hash"], rec["created_at"])
        return True

    def update_user(self, username: str, password: str) -> bool:
        """Update an operator's password. Returns False if user doesn't exist."""
        with self._lock:
            if username not in self._users:
                return False
            self._users[username]["password_hash"] = generate_password_hash(password)
            pw_hash = self._users[username]["password_hash"]
            created_at = self._users[username]["created_at"]
        if self._db is not None:
            self._db.save_user(username, pw_hash, created_at)
        return True

    def delete_user(self, username: str) -> bool:
        """Remove an operator account and revoke all active sessions."""
        with self._lock:
            if username not in self._users:
                return False
            del self._users[username]
            # Revoke all bearer tokens belonging to the deleted user
            self._tokens = {t: u for t, u in self._tokens.items() if u != username}
        if self._db is not None:
            self._db.delete_user(username)
        return True

    def authenticate(self, username: str, password: str) -> str | None:
        """Verify credentials. Returns a bearer token on success, None on failure."""
        with self._lock:
            user = self._users.get(username)
            if not user:
                return None
            if not check_password_hash(user["password_hash"], password):
                return None
            token = secrets.token_hex(32)
            self._tokens[token] = username
        return token

    def validate_token(self, token: str) -> str | None:
        """Return the username for a valid token, or None."""
        with self._lock:
            return self._tokens.get(token)

    def revoke_token(self, token: str):
        """Invalidate a token (logout)."""
        with self._lock:
            self._tokens.pop(token, None)
