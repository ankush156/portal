"""
Lightweight thread-safe in-memory TTL cache for read-mostly global metadata.
"""

import threading
import time
from typing import Any, Callable

_LOCK = threading.Lock()
_STORE: dict[str, tuple[float, Any]] = {}


def get_or_set(key: str, ttl_seconds: int, loader: Callable[[], Any]) -> Any:
    now = time.monotonic()
    with _LOCK:
        entry = _STORE.get(key)
        if entry is not None and entry[0] > now:
            return entry[1]

    value = loader()
    with _LOCK:
        _STORE[key] = (time.monotonic() + ttl_seconds, value)
    return value


def invalidate_prefix(prefix: str) -> None:
    with _LOCK:
        doomed = [k for k in _STORE if k.startswith(prefix)]
        for k in doomed:
            _STORE.pop(k, None)


def invalidate_user_dashboard(user_id: int) -> None:
    invalidate_prefix(f"dash:{user_id}:")
