"""Per-worker cache of authorized schedule rows. Never store member progress."""
from collections import OrderedDict
from hashlib import sha256
import json
import os
from threading import Lock
from time import monotonic

from database.companion import attach_member_progress, get_calendar_blocks, is_postgres

_entries = OrderedDict()
_lock = Lock()
_TTL = 120
_LIMIT = 64  # At most 16 MiB of serialized schedules per process.
_MAX_BYTES = 256 * 1024


def _signature(rows):
    return sha256(json.dumps(sorted(rows.items()), ensure_ascii=False).encode()).digest()


def _current(conn, ids, start, end, extra):
    # One snapshot of the visible range. xmin changes even for direct SQL edits.
    # Compare only displayed columns of joined tables (e.g. ignore user login writes).
    marks = ",".join(["%s"] * len(ids))
    with conn.cursor() as cur:
        cur.execute(f"""
            SELECT b.block_id, b.xmin::text, u.username, u.name, p.timezone,
                   s.segment_id, s.xmin::text, m.mock_name, sub.name
            FROM study_blocks b
            JOIN users u ON u.user_id=b.created_by
            JOIN study_plans p ON p.plan_id=b.plan_id
            LEFT JOIN study_block_segments s ON s.block_id=b.block_id AND s.archived_at IS NULL
            LEFT JOIN mock_tests m ON m.mock_test_id=s.mock_test_id
            LEFT JOIN subjects sub ON sub.subject_id=s.subject_id
            WHERE b.plan_id IN ({marks}) AND b.archived_at IS NULL
              AND (b.block_date BETWEEN %s AND %s OR b.block_date=%s)
        """, (*ids, start, end, extra))
        rows = {}
        for bid, rev, username, name, tz, sid, srev, mock, subject in cur:
            rows["b", bid] = (rev, username, name, tz)
            if sid is not None:
                rows["s", sid] = (srev, mock, subject)
        return _signature(rows)


def calendar_read(request, conn, ids, start, end, uid, *, extra_day=None):
    """Call only after fresh membership checks. Never share mutable response objects."""
    if not ids or not is_postgres(conn) or os.getenv("PORTAL_COMPANION_CACHE", "1") == "0":
        return get_calendar_blocks(conn, ids, start, end, uid, extra_day=extra_day)

    info = conn.info
    key = (info.host, info.port, info.dbname, info.user, uid, tuple(sorted(ids)), start, end, extra_day)
    with _lock:
        now = monotonic()
        for old in list(_entries):
            if _entries[old][0] <= now:
                del _entries[old]
        entry = _entries.get(key)
        if entry:
            _entries.move_to_end(key)

    if entry and entry[1] == _current(conn, ids, start, end, extra_day):
        blocks = json.loads(entry[2])
        status = "hit"
    else:
        versions = {}
        blocks = get_calendar_blocks(conn, ids, start, end, None, extra_day=extra_day, versions=versions)
        data = json.dumps(blocks, ensure_ascii=False, separators=(",", ":")).encode()
        status = "miss"
        if len(data) <= _MAX_BYTES:
            signature = _signature(versions)
            with _lock:
                _entries[key] = (monotonic() + _TTL, signature, data)
                _entries.move_to_end(key)
                if len(_entries) > _LIMIT:
                    _entries.popitem(last=False)
        else:
            status = "bypass"
    if request is not None:
        request.state.companion_cache = status
    if blocks:
        attach_member_progress(conn, blocks, uid)
    return blocks
