from paradigm.server.listeners.base import BaseListener
from paradigm.server.listeners.http import HttpListener, Listener

# type string → concrete listener class
LISTENER_TYPES: dict[str, type[BaseListener]] = {
    "http": HttpListener,
}

try:
    from paradigm.server.listeners.smb import SmbListener
    LISTENER_TYPES["smb"] = SmbListener
except ImportError:
    pass
