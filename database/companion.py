"""
Database helpers for the Companion collaborative study planner.
Supports PostgreSQL (Supabase) and MySQL.
"""

import json
import secrets
import uuid
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from typing import Optional

from database.database import bulk_execute_values, is_postgres


class CompanionConflict(ValueError):
    """A concurrent edit, stale activity identifier or protected block."""


def _new_invite_code() -> str:
    return secrets.token_urlsafe(8)


def get_user_plans(conn, user_id: int) -> list[dict]:
    """
    Returns all study plans where `user_id` is a member, along with their role
    and collaborator summaries.
    """
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(
            f"""
            SELECT
                sp.plan_id,
                sp.title,
                sp.owner_id,
                sp.invite_code,
                sp.invite_role,
                sp.timezone,
                sp.notes,
                sp.created_at,
                spm.role AS my_role
                {", prefs.pinned_at, COALESCE(prefs.show_in_global,TRUE) AS show_in_global" if is_postgres(conn) else ", NULL AS pinned_at, TRUE AS show_in_global"}
            FROM study_plans sp
            JOIN study_plan_members spm ON spm.plan_id = sp.plan_id
            {"LEFT JOIN study_plan_member_preferences prefs ON prefs.plan_id=spm.plan_id AND prefs.user_id=spm.user_id" if is_postgres(conn) else ""}
            WHERE spm.user_id = %s
            ORDER BY sp.created_at ASC
            """,
            (user_id,),
        )
        plans = cursor.fetchall()
        if not plans:
            return []

        plan_ids = [p["plan_id"] for p in plans]
        placeholders = ", ".join(["%s"] * len(plan_ids))
        cursor.execute(
            f"""
            SELECT
                spm.plan_id,
                spm.user_id,
                spm.role,
                u.username,
                u.name,
                u.avatar_url
            FROM study_plan_members spm
            JOIN users u ON u.user_id = spm.user_id
            WHERE spm.plan_id IN ({placeholders})
            ORDER BY spm.joined_at ASC
            """,
            tuple(plan_ids),
        )
        members_by_plan: dict[str, list[dict]] = {pid: [] for pid in plan_ids}
        for m in cursor.fetchall():
            members_by_plan[m["plan_id"]].append(
                {
                    "user_id": m["user_id"],
                    "role": m["role"],
                    "username": m["username"],
                    "name": m["name"],
                    "avatar_url": m.get("avatar_url"),
                }
            )

        cursor.execute(
            f"""
            SELECT plan_id, COUNT(*) AS cnt
            FROM study_blocks
            WHERE plan_id IN ({placeholders}) {"AND archived_at IS NULL" if is_postgres(conn) else ""}
            GROUP BY plan_id
            """,
            tuple(plan_ids),
        )
        counts_by_plan = {r["plan_id"]: int(r["cnt"]) for r in cursor.fetchall()}

        for p in plans:
            p["members"] = members_by_plan.get(p["plan_id"], [])
            p["block_count"] = counts_by_plan.get(p["plan_id"], 0)
            p["notes"] = p.get("notes") or ""
            if p["my_role"] not in ("owner", "admin"):
                p["invite_code"] = None
            if p.get("pinned_at"):
                p["pinned_at"] = p["pinned_at"].isoformat()
            if p.get("created_at"):
                p["created_at"] = p["created_at"].isoformat()
        return plans
    finally:
        cursor.close()


def create_study_plan(
    conn,
    owner_id: int,
    title: str,
    timezone: str = "Asia/Kolkata",
    invite_role: str = "viewer",
) -> dict:
    """Creates a new study plan and adds the creator as owner."""
    plan_id = str(uuid.uuid4())
    invite_code = _new_invite_code()
    clean_title = (title or "My Study Plan").strip()[:255] or "My Study Plan"
    clean_tz = (timezone or "Asia/Kolkata").strip()[:64] or "Asia/Kolkata"
    clean_invite_role = invite_role if invite_role in ("editor","admin","viewer") else "viewer"

    cursor = conn.cursor()
    try:
        cursor.execute(
            """
            INSERT INTO study_plans (plan_id, title, owner_id, invite_code, invite_role, timezone)
            VALUES (%s, %s, %s, %s, %s, %s)
            """,
            (plan_id, clean_title, owner_id, invite_code, clean_invite_role, clean_tz),
        )
        cursor.execute(
            """
            INSERT INTO study_plan_members (plan_id, user_id, role)
            VALUES (%s, %s, 'owner')
            """,
            (plan_id, owner_id),
        )
    finally:
        cursor.close()

    return {
        "plan_id": plan_id,
        "title": clean_title,
        "owner_id": owner_id,
        "invite_code": invite_code,
        "invite_role": clean_invite_role,
        "timezone": clean_tz,
        "my_role": "owner",
    }


def get_plan_membership(conn, plan_id: str, user_id: int) -> Optional[dict]:
    """Returns membership row + plan metadata if user belongs to the plan."""
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(
            """
            SELECT
                sp.plan_id,
                sp.title,
                sp.owner_id,
                sp.invite_code,
                sp.invite_role,
                sp.timezone,
                sp.notes,
                spm.role
            FROM study_plans sp
            JOIN study_plan_members spm ON spm.plan_id = sp.plan_id
            WHERE sp.plan_id = %s AND spm.user_id = %s
            """,
            (plan_id, user_id),
        )
        return cursor.fetchone()
    finally:
        cursor.close()


def get_plan_members(conn, plan_id: str) -> list[dict]:
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(
            """
            SELECT
                spm.user_id,
                spm.role,
                spm.joined_at,
                u.username,
                u.name,
                u.email,
                u.avatar_url
            FROM study_plan_members spm
            JOIN users u ON u.user_id = spm.user_id
            WHERE spm.plan_id = %s
            ORDER BY
                CASE spm.role WHEN 'owner' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END,
                spm.joined_at ASC
            """,
            (plan_id,),
        )
        rows = cursor.fetchall()
        for r in rows:
            if r.get("joined_at"):
                r["joined_at"] = r["joined_at"].isoformat()
        return rows
    finally:
        cursor.close()


def find_user_by_identifier(conn, identifier: str) -> Optional[dict]:
    cleaned = (identifier or "").strip().lstrip("@").lower()
    if not cleaned:
        return None
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(
            """
            SELECT user_id, username, name, email, avatar_url
            FROM users
            WHERE LOWER(username) = %s OR LOWER(email) = %s
            LIMIT 1
            """,
            (cleaned, cleaned),
        )
        return cursor.fetchone()
    finally:
        cursor.close()


def upsert_plan_member(conn, plan_id: str, user_id: int, role: str) -> None:
    clean_role = role if role in ("editor","admin","viewer") else "viewer"
    cursor = conn.cursor(dictionary=True)
    try:
        if is_postgres(conn):
            cursor.execute(
                """
                INSERT INTO study_plan_members (plan_id, user_id, role)
                VALUES (%s, %s, %s)
                ON CONFLICT (plan_id, user_id) DO UPDATE
                SET role = EXCLUDED.role
                WHERE study_plan_members.role <> 'owner'
                """,
                (plan_id, user_id, clean_role),
            )
            return

        cursor.execute(
            "SELECT role FROM study_plan_members WHERE plan_id = %s AND user_id = %s",
            (plan_id, user_id),
        )
        existing = cursor.fetchone()
        if existing:
            if existing["role"] == "owner":
                return
            cursor.execute(
                "UPDATE study_plan_members SET role = %s WHERE plan_id = %s AND user_id = %s",
                (clean_role, plan_id, user_id),
            )
        else:
            cursor.execute(
                """
                INSERT INTO study_plan_members (plan_id, user_id, role)
                VALUES (%s, %s, %s)
                """,
                (plan_id, user_id, clean_role),
            )
    finally:
        cursor.close()


def remove_plan_member(conn, plan_id: str, target_user_id: int) -> bool:
    cursor = conn.cursor()
    try:
        cursor.execute(
            """
            DELETE FROM study_plan_members
            WHERE plan_id = %s AND user_id = %s AND role != 'owner'
            """,
            (plan_id, target_user_id),
        )
        return cursor.rowcount > 0
    finally:
        cursor.close()


def join_plan_by_invite_code(conn, invite_code: str, user_id: int) -> Optional[dict]:
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(
            "SELECT plan_id, title, invite_role FROM study_plans WHERE invite_code = %s",
            (invite_code.strip(),),
        )
        plan = cursor.fetchone()
        if not plan:
            return None

        cursor.execute(
            "SELECT role FROM study_plan_members WHERE plan_id = %s AND user_id = %s",
            (plan["plan_id"], user_id),
        )
        existing = cursor.fetchone()
        if existing:
            return {"plan_id": plan["plan_id"], "title": plan["title"], "role": existing["role"]}

        role = plan["invite_role"] if plan["invite_role"] in ("admin", "editor", "viewer") else "viewer"
        cursor.execute(
            "INSERT INTO study_plan_members (plan_id, user_id, role) VALUES (%s, %s, %s)",
            (plan["plan_id"], user_id, role),
        )
        return {"plan_id": plan["plan_id"], "title": plan["title"], "role": role}
    finally:
        cursor.close()


def update_plan_settings(
    conn,
    plan_id: str,
    title: Optional[str] = None,
    invite_role: Optional[str] = None,
    timezone: Optional[str] = None,
) -> None:
    sets = []
    params = []
    if title is not None and title.strip():
        sets.append("title = %s")
        params.append(title.strip()[:255])
    if invite_role in ("admin", "editor", "viewer"):
        sets.append("invite_role = %s")
        params.append(invite_role)
    if timezone is not None and timezone.strip():
        sets.append("timezone = %s")
        params.append(timezone.strip()[:64])
    if not sets:
        return
    params.append(plan_id)
    cursor = conn.cursor()
    try:
        cursor.execute(
            f"UPDATE study_plans SET {', '.join(sets)} WHERE plan_id = %s",
            tuple(params),
        )
    finally:
        cursor.close()


def delete_study_plan(conn, plan_id: str) -> None:
    cursor = conn.cursor()
    try:
        cursor.execute("DELETE FROM study_plans WHERE plan_id = %s", (plan_id,))
    finally:
        cursor.close()


def get_plan_blocks(conn, plan_id: str, start_date: str, end_date: str, user_id: Optional[int] = None) -> list[dict]:
    """Returns blocks with ordered child segments (1..N) for the requested date range."""
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(
            f"""
            SELECT
                sb.block_id,
                sb.plan_id,
                sb.created_by,
                sb.title,
                sb.block_date,
                sb.start_minute,
                sb.end_minute,
                sb.color,
                sb.updated_at,
                {"sb.version, sb.locked, sb.series_id, sb.series_occurrence_date," if is_postgres(conn) else "1 AS version, FALSE AS locked,"}
                u.username AS creator_username,
                u.name AS creator_name,
                sp.timezone
            FROM study_blocks sb
            JOIN users u ON u.user_id = sb.created_by
            JOIN study_plans sp ON sp.plan_id = sb.plan_id
            WHERE sb.plan_id = %s
              {"AND sb.archived_at IS NULL" if is_postgres(conn) else ""}
              AND sb.block_date >= %s
              AND sb.block_date <= %s
            ORDER BY sb.block_date ASC, sb.start_minute ASC
            """,
            (plan_id, start_date, end_date),
        )
        blocks = cursor.fetchall()
        if not blocks:
            return []

        block_ids = [b["block_id"] for b in blocks]
        placeholders = ", ".join(["%s"] * len(block_ids))
        cursor.execute(
            f"""
            SELECT
                sbs.segment_id,
                sbs.block_id,
                sbs.position,
                sbs.mode,
                sbs.title,
                sbs.start_minute,
                sbs.end_minute,
                sbs.mock_test_id,
                sbs.notes,
                sbs.question_config,
                {"sbs.locked, sbs.subject_id, sbs.activity_type, sbs.linked_mock_segment_id, sbs.auto_link," if is_postgres(conn) else "FALSE AS locked,"}
                mt.mock_name
            FROM study_block_segments sbs
            LEFT JOIN mock_tests mt ON mt.mock_test_id = sbs.mock_test_id
            WHERE sbs.block_id IN ({placeholders})
              {"AND sbs.archived_at IS NULL" if is_postgres(conn) else ""}
            ORDER BY sbs.position ASC
            """,
            tuple(block_ids),
        )
        segs_by_block: dict[str, list[dict]] = {bid: [] for bid in block_ids}
        for s in cursor.fetchall():
            raw_cfg = s.get("question_config")
            parsed_cfg = None
            if isinstance(raw_cfg, (dict, list)):
                parsed_cfg = raw_cfg
            elif isinstance(raw_cfg, str) and raw_cfg.strip():
                try:
                    parsed_cfg = json.loads(raw_cfg)
                except Exception:
                    parsed_cfg = None
            segs_by_block[s["block_id"]].append(
                {
                    "segment_id": s["segment_id"],
                    "position": s["position"],
                    "mode": s["mode"],
                    "title": s["title"],
                    "start_minute": int(s["start_minute"]),
                    "end_minute": int(s["end_minute"]),
                    "mock_test_id": s.get("mock_test_id"),
                    "mock_name": s.get("mock_name"),
                    "notes": s.get("notes") or "",
                    "question_config": parsed_cfg,
                    "locked": bool(s.get("locked")),
                    "subject_id": s.get("subject_id"),
                    "activity_type": s.get("activity_type"),
                    "linked_mock_segment_id": s.get("linked_mock_segment_id"),
                    "auto_link": s.get("auto_link", True),
                }
            )

        for b in blocks:
            b["block_date"] = str(b["block_date"])
            b["start_minute"] = int(b["start_minute"])
            b["end_minute"] = int(b["end_minute"])
            if b.get("updated_at"):
                b["updated_at"] = b["updated_at"].isoformat()
            if b.get("series_occurrence_date"):
                b["series_occurrence_date"] = str(b["series_occurrence_date"])
            b["segments"] = segs_by_block.get(b["block_id"], [])
        if user_id is not None and is_postgres(conn):
            attach_member_progress(conn, blocks, user_id)
        return blocks
    finally:
        cursor.close()


def get_other_plans_busy_blocks(
    conn,
    user_id: int,
    exclude_plan_id: str,
    start_date: str,
    end_date: str,
) -> list[dict]:
    """
    Returns blocks from the user's OTHER plans in the same date range so they can
    spot cross-calendar time conflicts before scheduling.
    """
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(
            f"""
            SELECT
                sb.block_id,
                sb.plan_id,
                sp.title AS plan_title,
                sb.title,
                sb.block_date,
                sb.start_minute,
                sb.end_minute
            FROM study_blocks sb
            JOIN study_plans sp ON sp.plan_id = sb.plan_id
            JOIN study_plan_members spm ON spm.plan_id = sp.plan_id
            WHERE spm.user_id = %s
              AND sb.plan_id != %s
              {"AND sb.archived_at IS NULL" if is_postgres(conn) else ""}
              AND sb.block_date >= %s
              AND sb.block_date <= %s
            ORDER BY sb.block_date ASC, sb.start_minute ASC
            """,
            (user_id, exclude_plan_id, start_date, end_date),
        )
        rows = cursor.fetchall()
        for r in rows:
            r["block_date"] = str(r["block_date"])
            r["start_minute"] = int(r["start_minute"])
            r["end_minute"] = int(r["end_minute"])
        return rows
    finally:
        cursor.close()


def find_cross_plan_conflicts(
    conn,
    user_id: int,
    exclude_plan_id: str,
    block_date: str,
    start_minute: int,
    end_minute: int,
) -> list[dict]:
    """Finds overlapping blocks in any other study plan the user belongs to."""
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(
            f"""
            SELECT
                sb.block_id,
                sb.plan_id,
                sp.title AS plan_title,
                sb.title,
                sb.start_minute,
                sb.end_minute
            FROM study_blocks sb
            JOIN study_plans sp ON sp.plan_id = sb.plan_id
            JOIN study_plan_members spm ON spm.plan_id = sp.plan_id
            WHERE spm.user_id = %s
              AND sb.plan_id != %s
              {"AND sb.archived_at IS NULL" if is_postgres(conn) else ""}
              AND sb.block_date = %s
              AND sb.start_minute < %s
              AND sb.end_minute > %s
            """,
            (user_id, exclude_plan_id, block_date, end_minute, start_minute),
        )
        rows = cursor.fetchall()
        for r in rows:
            r["start_minute"] = int(r["start_minute"])
            r["end_minute"] = int(r["end_minute"])
        return rows
    finally:
        cursor.close()


def create_study_block(
    conn,
    plan_id: str,
    created_by: int,
    title: str,
    block_date: str,
    start_minute: int,
    end_minute: int,
    color: str,
    segments: list[dict],
) -> str:
    block_id = str(uuid.uuid4())
    cursor = conn.cursor()
    try:
        cursor.execute(
            """
            INSERT INTO study_blocks (block_id, plan_id, created_by, title, block_date, start_minute, end_minute, color)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (block_id, plan_id, created_by, title, block_date, start_minute, end_minute, color),
        )
        _insert_segments(conn, cursor, block_id, segments)
        return block_id
    finally:
        cursor.close()


def _segment_identity_plan(existing: list[dict], incoming: list[dict]) -> list[Optional[str]]:
    """Existing IDs are immutable and scoped to this block. Explicit null is new.

    Older clients that omit IDs may reuse an absolutely matching row only.
    Ambiguous legacy edits are rejected rather than destroying or reassigning history.
    """
    by_id = {str(row["segment_id"]).strip(): row for row in existing}
    used = set()
    out = []
    for seg in incoming:
        if "segment_id" in seg:
            sid = str(seg["segment_id"]).strip() if seg["segment_id"] else None
        else:
            matches = [
                key for key, row in by_id.items()
                if key not in used and all(row[field] == seg[field] for field in ("mode", "title", "start_minute", "end_minute"))
            ]
            if len(matches) != 1:
                raise CompanionConflict("Refresh the block editor before saving this activity.")
            sid = matches[0]
        if sid and (sid not in by_id or sid in used):
            raise CompanionConflict("Stale, duplicate, or unrelated activity ID. Reload the block.")
        if sid:
            used.add(sid)
        out.append(sid)
    return out


def _config_text(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False) if isinstance(value, (dict, list)) else (value if isinstance(value, str) else None)


def _segment_fields(seg):
    return (seg["mode"], seg["title"], seg["start_minute"], seg["end_minute"],
            seg.get("mock_test_id") or None, seg.get("notes") or None,
            _config_text(seg.get("question_config")))


def update_study_block(
    conn,
    block_id: str,
    title: str,
    block_date: str,
    start_minute: int,
    end_minute: int,
    color: str,
    segments: list[dict],
    expected_version: Optional[int] = None,
) -> dict:
    """Persist the same child IDs in one locked transaction; archive deliberate removals."""
    pg = is_postgres(conn)
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(
            f"SELECT block_id, title, block_date, start_minute, end_minute, color, "
            f"{'version, locked' if pg else '1 AS version, FALSE AS locked'} "
            f"FROM study_blocks WHERE block_id = %s {'AND archived_at IS NULL' if pg else ''} FOR UPDATE",
            (block_id,),
        )
        parent = cursor.fetchone()
        if not parent or parent["locked"]:
            raise CompanionConflict("This block no longer exists or is locked.")
        if expected_version is not None and int(parent["version"]) != expected_version:
            raise CompanionConflict("This block changed since you opened it. Reload before saving.")
        cursor.execute(
            f"SELECT segment_id, position, mode, title, start_minute, end_minute, mock_test_id, notes, question_config, "
            f"{'locked' if pg else 'FALSE AS locked'} FROM study_block_segments "
            f"WHERE block_id = %s {'AND archived_at IS NULL' if pg else ''} ORDER BY position FOR UPDATE",
            (block_id,),
        )
        existing = cursor.fetchall()
        ids = _segment_identity_plan(existing, segments)
        by_id = {str(row["segment_id"]).strip(): row for row in existing}
        removed = set(by_id) - {sid for sid in ids if sid}
        parent_time_changed = str(parent["block_date"]) != str(block_date) or int(parent["start_minute"]) != start_minute or int(parent["end_minute"]) != end_minute
        for sid, row in by_id.items():
            if row.get("locked"):
                if sid in removed or parent_time_changed:
                    raise CompanionConflict("Unlock the protected activity before altering this block.")
                seg = segments[ids.index(sid)]
                old = list(_segment_fields(row))
                # Existing persisted JSON may differ only by object key ordering.
                if old[-1]:
                    try:
                        old[-1] = _config_text(json.loads(old[-1]))
                    except (ValueError, TypeError):
                        pass
                if tuple(old) != _segment_fields(seg) or int(row["position"]) != ids.index(sid) + 1:
                    raise CompanionConflict("Unlock the protected activity before editing it.")
        # Keep historical rows and identifiers. Move existing positions to a temporary,
        # collision-free range before reordered/new children take positions 1..N.
        cursor.execute("SELECT COALESCE(MAX(position), 0) AS max_pos FROM study_block_segments WHERE block_id = %s", (block_id,))
        offset = int(cursor.fetchone()["max_pos"]) + len(segments) + 1
        cursor.execute(
            f"UPDATE study_block_segments SET position = position + %s WHERE block_id = %s {'AND archived_at IS NULL' if pg else ''}",
            (offset, block_id),
        )
        for sid in removed:
            if pg:
                cursor.execute("UPDATE study_block_segments SET archived_at = CURRENT_TIMESTAMP WHERE segment_id = %s AND block_id = %s", (sid, block_id))
            else:
                cursor.execute("DELETE FROM study_block_segments WHERE segment_id = %s AND block_id = %s", (sid, block_id))
        result_ids = []
        for position, (sid, seg) in enumerate(zip(ids, segments), start=1):
            fields = _segment_fields(seg)
            if sid:
                cursor.execute("""UPDATE study_block_segments SET position=%s, mode=%s, title=%s,
                  start_minute=%s, end_minute=%s, mock_test_id=%s, notes=%s, question_config=%s
                  WHERE segment_id=%s AND block_id=%s""", (position, *fields, sid, block_id))
            else:
                sid = str(uuid.uuid4())
                cursor.execute("""INSERT INTO study_block_segments
                  (segment_id,block_id,position,mode,title,start_minute,end_minute,mock_test_id,notes,question_config)
                  VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""", (sid, block_id, position, *fields))
            if pg:
                _write_segment_metadata(cursor,sid,seg)
            result_ids.append(sid)
        cursor.execute(
            f"""UPDATE study_blocks SET title=%s, block_date=%s,start_minute=%s,end_minute=%s,color=%s,
                 updated_at=CURRENT_TIMESTAMP {' , version=version+1' if pg else ''}
                 WHERE block_id=%s""",
            (title, block_date, start_minute, end_minute, color, block_id),
        )
        return {"segment_ids": result_ids, "version": int(parent["version"])+(1 if pg else 0)}
    finally:
        cursor.close()


def _write_segment_metadata(cursor, sid, seg):
    columns = ("subject_id","activity_type","linked_mock_segment_id","auto_link")
    fields = [(key,seg[key]) for key in columns if key in seg]
    if seg["mode"] != "analysis":
        # Prevent stale links when the user changes mode.
        fields = [(k,v) for k,v in fields if k not in ("linked_mock_segment_id","auto_link")]
        fields.append(("linked_mock_segment_id",None))
    if fields:
        cursor.execute("UPDATE study_block_segments SET "+", ".join(k+"=%s" for k,_ in fields)+" WHERE segment_id=%s",
            (*[v for _,v in fields],sid))


def _insert_segments(conn, cursor, block_id: str, segments: list[dict]) -> None:
    rows = [
        (str(uuid.uuid4()), block_id, idx, *_segment_fields(seg))
        for idx, seg in enumerate(segments, start=1)
    ]
    bulk_execute_values(
        conn, cursor,
        pg_sql="""INSERT INTO study_block_segments
          (segment_id,block_id,position,mode,title,start_minute,end_minute,mock_test_id,notes,question_config) VALUES %s""",
        mysql_sql="""INSERT INTO study_block_segments
          (segment_id,block_id,position,mode,title,start_minute,end_minute,mock_test_id,notes,question_config)
          VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
        rows=rows,
    )
    if is_postgres(conn):
        for row, seg in zip(rows,segments):
            _write_segment_metadata(cursor,row[0],seg)


def get_block_segment_ids(conn, block_id: str) -> list[str]:
    cursor = conn.cursor()
    try:
        cursor.execute(f"SELECT segment_id FROM study_block_segments WHERE block_id=%s {'AND archived_at IS NULL' if is_postgres(conn) else ''} ORDER BY position", (block_id,))
        return [str(r[0]).strip() for r in cursor.fetchall()]
    finally:
        cursor.close()


def get_block_by_id(conn, block_id: str) -> Optional[dict]:
    cursor = conn.cursor(dictionary=True)
    try:
        pg = is_postgres(conn)
        cursor.execute(
            f"SELECT block_id, plan_id, created_by, title, block_date, start_minute, end_minute, color, "
            f"{'version, locked' if pg else '1 AS version, FALSE AS locked'} FROM study_blocks WHERE block_id = %s "
            f"{'AND archived_at IS NULL' if pg else ''}", (block_id,),
        )
        row = cursor.fetchone()
        if row:
            row["block_date"] = str(row["block_date"])
            row["start_minute"] = int(row["start_minute"])
            row["end_minute"] = int(row["end_minute"])
        return row
    finally:
        cursor.close()


def delete_study_block(conn, block_id: str) -> None:
    cursor = conn.cursor(dictionary=True)
    try:
        pg = is_postgres(conn)
        if pg:
            cursor.execute("SELECT locked FROM study_blocks WHERE block_id=%s AND archived_at IS NULL FOR UPDATE", (block_id,))
            block = cursor.fetchone()
            cursor.execute("SELECT 1 FROM study_block_segments WHERE block_id=%s AND archived_at IS NULL AND locked=TRUE LIMIT 1", (block_id,))
            if not block or block["locked"] or cursor.fetchone():
                raise CompanionConflict("Unlock the block and its activities before deleting.")
            cursor.execute("UPDATE study_blocks SET archived_at=CURRENT_TIMESTAMP, version=version+1 WHERE block_id=%s", (block_id,))
        else:
            cursor.execute("DELETE FROM study_blocks WHERE block_id=%s", (block_id,))
    finally:
        cursor.close()


def get_segment_with_plan(conn, segment_id: str) -> Optional[dict]:
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(
            f"""
            SELECT
                sbs.segment_id,
                sbs.block_id,
                sbs.mode,
                sbs.title,
                sbs.start_minute,
                sbs.end_minute,
                sbs.mock_test_id,
                sbs.notes,
                sbs.question_config,
                sb.plan_id,
                sb.block_date,
                sb.start_minute AS block_start_minute,
                sb.end_minute AS block_end_minute,
                {"sb.locked AS block_locked, sbs.locked AS segment_locked," if is_postgres(conn) else "FALSE AS block_locked, FALSE AS segment_locked,"}
                sp.timezone
            FROM study_block_segments sbs
            JOIN study_blocks sb ON sb.block_id = sbs.block_id
            JOIN study_plans sp ON sp.plan_id = sb.plan_id
            WHERE sbs.segment_id = %s
              {"AND sbs.archived_at IS NULL AND sb.archived_at IS NULL" if is_postgres(conn) else ""}
            """,
            (segment_id,),
        )
        row = cursor.fetchone()
        if row:
            row["block_date"] = str(row["block_date"])
            row["start_minute"] = int(row["start_minute"])
            row["end_minute"] = int(row["end_minute"])
            raw_cfg = row.get("question_config")
            if isinstance(raw_cfg, str) and raw_cfg.strip():
                try:
                    row["question_config"] = json.loads(raw_cfg)
                except Exception:
                    row["question_config"] = None
        return row
    finally:
        cursor.close()


def get_companion_mock_tests(conn, user_id: int) -> list[dict]:
    """Returns active mock tests owned by `user_id` for scheduling in Companion."""
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(
            """
            SELECT
                mt.mock_test_id,
                mt.mock_name,
                mt.category,
                mt.total_questions,
                s.name AS subject_name
            FROM mock_tests mt
            JOIN subjects s ON s.subject_id = mt.subject_id
            WHERE mt.is_active = TRUE AND mt.user_id = %s
            ORDER BY mt.created_at DESC
            """,
            (user_id,),
        )
        return cursor.fetchall()
    finally:
        cursor.close()


def get_yesterday_wrong_questions(
    conn,
    user_id: int,
    subject_id: Optional[str] = None,
    limit: int = 10,
) -> dict:
    """Returns yesterday's wrong question IDs (and total available count) for `user_id`, optionally filtered by subject_id."""
    cursor = conn.cursor(dictionary=True)
    try:
        date_cond = (
            "ta.started_at >= (CURRENT_DATE - INTERVAL '1 day') AND ta.started_at < CURRENT_DATE"
            if is_postgres(conn)
            else "ta.started_at >= DATE_SUB(CURDATE(), INTERVAL 1 DAY) AND ta.started_at < CURDATE()"
        )
        params: list = [user_id]
        subj_sql = ""
        if subject_id is not None and str(subject_id).strip().lower() not in ("", "all"):
            try:
                subj_val = int(str(subject_id).strip())
                subj_sql = " AND q.subject_id = %s"
                params.append(subj_val)
            except ValueError:
                pass

        cursor.execute(
            f"""
            SELECT DISTINCT taa.question_id
            FROM test_attempt_answers taa
            JOIN test_attempts ta ON ta.attempt_id = taa.attempt_id
            JOIN questions q ON q.question_id = taa.question_id
            WHERE ta.user_id = %s
              AND taa.is_correct = FALSE
              AND taa.selected_answer IS NOT NULL
              AND {date_cond}
              {subj_sql}
            LIMIT %s
            """,
            tuple(params + [max(1, min(int(limit or 10), 200))]),
        )
        rows = cursor.fetchall()
        q_ids = [r["question_id"] for r in rows]
        return {"available_count": len(q_ids), "question_ids": q_ids}
    finally:
        cursor.close()


def resolve_composed_questions(conn, user_id: int, question_config: dict) -> list[str]:
    """Resolves deduplicated question IDs from a segment's composed question_config."""
    from database.mock_tests import get_mock_test_question_ids

    seen: set[str] = set()
    ordered: list[str] = []

    def _add(ids: list[str]):
        for qid in ids:
            if qid and qid not in seen:
                seen.add(qid)
                ordered.append(qid)

    batches = question_config.get("batches") or []
    rand_fn = "RANDOM()" if is_postgres(conn) else "RAND()"
    cursor = conn.cursor()
    try:
        for b in batches:
            kind = b.get("kind")
            cnt = max(1, min(int(b.get("count") or 10), 200))
            if kind == "existing" and b.get("mock_test_id"):
                qids = get_mock_test_question_ids(conn, b["mock_test_id"], user_id=None)
                _add(qids[:cnt])
            elif kind == "4tier" and b.get("subject_id"):
                conds = ["subject_id = %s"]
                params: list = [int(b["subject_id"])]
                if b.get("sub_subject_id"):
                    conds.append("sub_subject_id = %s")
                    params.append(int(b["sub_subject_id"]))
                if b.get("topic_id"):
                    conds.append("topic_id = %s")
                    params.append(int(b["topic_id"]))
                if b.get("sub_topic_id"):
                    conds.append("sub_topic_id = %s")
                    params.append(int(b["sub_topic_id"]))
                where_sql = " AND ".join(conds)
                cursor.execute(
                    f"SELECT question_id FROM questions WHERE {where_sql} ORDER BY {rand_fn} LIMIT %s",
                    tuple(params + [cnt]),
                )
                _add([r[0] for r in cursor.fetchall()])
    finally:
        cursor.close()

    rev = question_config.get("revision") or {}
    if rev.get("enabled"):
        yw = get_yesterday_wrong_questions(
            conn,
            user_id=user_id,
            subject_id=rev.get("subject_id"),
            limit=int(rev.get("count") or 10),
        )
        _add(yw.get("question_ids") or [])

    return ordered


def get_plan_notes(conn, plan_id: str) -> str:
    cursor = conn.cursor()
    try:
        cursor.execute("SELECT notes FROM study_plans WHERE plan_id = %s", (plan_id,))
        row = cursor.fetchone()
        return (row[0] or "") if row else ""
    finally:
        cursor.close()


def update_plan_notes(conn, plan_id: str, notes: str) -> None:
    cursor = conn.cursor()
    try:
        cursor.execute(
            "UPDATE study_plans SET notes = %s WHERE plan_id = %s",
            (notes or "", plan_id),
        )
    finally:
        cursor.close()


def get_plan_tasks(conn, plan_id: str) -> list[dict]:
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(
            """
            SELECT task_id, plan_id, text, is_done, created_by, created_at
            FROM study_plan_tasks
            WHERE plan_id = %s
            ORDER BY created_at ASC
            """,
            (plan_id,),
        )
        rows = cursor.fetchall()
        for r in rows:
            r["is_done"] = bool(r["is_done"])
            if r.get("created_at"):
                r["created_at"] = r["created_at"].isoformat()
        return rows
    finally:
        cursor.close()


def create_plan_task(conn, plan_id: str, user_id: int, text: str) -> dict:
    task_id = str(uuid.uuid4())
    clean = (text or "").strip()[:500]
    cursor = conn.cursor()
    try:
        cursor.execute(
            """
            INSERT INTO study_plan_tasks (task_id, plan_id, text, is_done, created_by)
            VALUES (%s, %s, %s, FALSE, %s)
            """,
            (task_id, plan_id, clean, user_id),
        )
    finally:
        cursor.close()
    return {"task_id": task_id, "plan_id": plan_id, "text": clean, "is_done": False, "created_by": user_id}


def update_plan_task(conn, task_id: str, is_done: bool) -> Optional[str]:
    cursor = conn.cursor()
    try:
        cursor.execute("SELECT plan_id FROM study_plan_tasks WHERE task_id = %s", (task_id,))
        row = cursor.fetchone()
        if not row:
            return None
        cursor.execute(
            "UPDATE study_plan_tasks SET is_done = %s WHERE task_id = %s",
            (bool(is_done), task_id),
        )
        return row[0]
    finally:
        cursor.close()


def delete_plan_task(conn, task_id: str) -> Optional[str]:
    cursor = conn.cursor()
    try:
        cursor.execute("SELECT plan_id FROM study_plan_tasks WHERE task_id = %s", (task_id,))
        row = cursor.fetchone()
        if not row:
            return None
        cursor.execute("DELETE FROM study_plan_tasks WHERE task_id = %s", (task_id,))
        return row[0]
    finally:
        cursor.close()

# ============================================================
# Companion v16: user-scoped tracking and personal preferences
# ============================================================
STATUS_LABELS = {
    "scheduled": "Scheduled", "in_progress": "In progress", "partial": "Partially completed",
    "completed": "Completed", "skipped": "Skipped", "rescheduled": "Rescheduled",
}


def plan_time(block, minute):
    try:
        tz = ZoneInfo(block.get("timezone") or "Asia/Kolkata")
    except ZoneInfoNotFoundError:
        tz = timezone.utc
    day = date.fromisoformat(str(block["block_date"])[:10])
    return datetime.combine(day, time(), tzinfo=tz) + timedelta(minutes=int(minute))


def _aware(value):
    if not value:
        return None
    if isinstance(value, str):
        value = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def effective_progress(block, segment, progress=None, now=None):
    """Pure state derivation. Passing time NEVER creates an explicit Skip."""
    now = _aware(now) or datetime.now(timezone.utc)
    item = progress or {}
    state = item.get("state") or "scheduled"
    recorded = max(int(item.get("recorded_seconds") or 0), 0)
    active_since = _aware(item.get("active_since"))
    end = plan_time(block, segment["end_minute"])
    if active_since and state == "in_progress":
        recorded += max(0, int((now - active_since).total_seconds()))
    expired = now >= end and state in ("scheduled", "rescheduled")
    state = "partial" if expired else state
    percent = int(item.get("completion_percent") or 0)
    return {
        "state": STATUS_LABELS[state], "state_code": state,
        "percent": 100 if state == "completed" else percent,
        "seconds": recorded, "started": active_since.isoformat() if active_since else None,
        "personal_notes": item.get("personal_notes") or "", "remarks": item.get("remarks") or "",
        "auto_partial": bool(expired or item.get("auto_partial")),
    }


def attach_member_progress(conn, blocks, user_id):
    """Never read another collaborator's progress or answer snapshots."""
    ids = [seg["segment_id"] for block in blocks for seg in block["segments"]]
    if not ids:
        return
    marks = ",".join(["%s"] * len(ids))
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(f"""SELECT segment_id,state,completion_percent,recorded_seconds,active_since,
              personal_notes,remarks,auto_partial
            FROM study_segment_progress WHERE user_id=%s AND segment_id IN ({marks})""",
            (user_id, *ids))
        progress = {r["segment_id"]: r for r in cursor.fetchall()}
        cursor.execute(f"""SELECT DISTINCT ON (r.segment_id) r.segment_id,r.run_id,r.test_id,r.run_status,
            r.attempt_id,r.expires_at,r.duration_seconds,a.score,a.correct_count,a.incorrect_count,
            a.unanswered_count,a.total_questions,a.accuracy,a.time_taken
            FROM study_segment_mock_runs r LEFT JOIN test_attempts a ON a.attempt_id=r.attempt_id AND a.user_id=r.user_id
            WHERE r.user_id=%s AND r.segment_id IN ({marks})
            ORDER BY r.segment_id,r.started_at DESC,r.run_id DESC""", (user_id,*ids))
        runs = {r["segment_id"]: r for r in cursor.fetchall()}
        for block in blocks:
            for segment in block["segments"]:
                sid = segment["segment_id"]
                track = effective_progress(block, segment, progress.get(sid))
                run = runs.get(sid)
                if run:
                    mock = {
                        "run_id": run["run_id"], "test_id": run["test_id"], "status": run["run_status"],
                        "attempt_id": run["attempt_id"], "expires_at": run["expires_at"].isoformat(),
                        "duration_seconds": run["duration_seconds"],
                    }
                    if run["attempt_id"]:
                        mock["result"] = {
                            "score": float(run["score"] or 0), "correct": int(run["correct_count"] or 0),
                            "wrong": int(run["incorrect_count"] or 0), "skipped": int(run["unanswered_count"] or 0),
                            "total": int(run["total_questions"] or 0), "accuracy": float(run["accuracy"] or 0),
                            "seconds": int(run["time_taken"] or 0),
                        }
                    segment["mock_run"] = mock
                segment["track"] = track
    finally:
        cursor.close()


def update_segment_progress(conn, segment, user_id, changes, now=None):
    now = _aware(now) or datetime.now(timezone.utc)
    cursor = conn.cursor(dictionary=True)
    try:
        # Serialize progression with activity edits/locks.
        cursor.execute("""SELECT sb.locked AS block_locked,sbs.locked AS segment_locked
            FROM study_block_segments sbs JOIN study_blocks sb ON sb.block_id=sbs.block_id
            WHERE segment_id=%s AND sb.archived_at IS NULL AND sbs.archived_at IS NULL
            FOR UPDATE OF sb,sbs""", (segment["segment_id"],))
        locks = cursor.fetchone()
        if not locks or locks["block_locked"] or locks["segment_locked"]:
            raise CompanionConflict("This activity has been removed or locked.")
        cursor.execute("""SELECT * FROM study_segment_progress WHERE segment_id=%s AND user_id=%s FOR UPDATE""",
            (segment["segment_id"],user_id))
        old = cursor.fetchone() or {}
        state = changes.get("state") or old.get("state") or effective_progress(segment, segment, now=now)["state_code"]
        saved = effective_progress(segment,segment,old,now=now)
        percent = changes.get("completion_percent")
        if percent is None:
            percent = 100 if state=="completed" else (saved["percent"] if old.get("state")==state else (50 if state=="partial" else 0))
        seconds = changes.get("recorded_seconds")
        if seconds is None:
            seconds = saved["seconds"]
            if state=="completed" and seconds==0:
                seconds=(int(segment["end_minute"])-int(segment["start_minute"]))*60
        active = now if state=="in_progress" else None
        # Preserve a supplied running timer unless the state is intentionally changed.
        if state=="in_progress" and old.get("state")=="in_progress" and old.get("active_since") and "recorded_seconds" not in changes:
            # saved seconds already includes elapsed; reset anchor to now.
            active = now
        notes = changes.get("personal_notes",old.get("personal_notes"))
        remarks = changes.get("remarks",old.get("remarks"))
        cursor.execute("""INSERT INTO study_segment_progress
            (segment_id,user_id,state,completion_percent,recorded_seconds,active_since,personal_notes,remarks,auto_partial)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,FALSE)
            ON CONFLICT (segment_id,user_id) DO UPDATE SET state=EXCLUDED.state,
              completion_percent=EXCLUDED.completion_percent,recorded_seconds=EXCLUDED.recorded_seconds,
              active_since=EXCLUDED.active_since,personal_notes=EXCLUDED.personal_notes,remarks=EXCLUDED.remarks,
              auto_partial=FALSE,updated_at=CURRENT_TIMESTAMP
            RETURNING state,completion_percent,recorded_seconds,active_since,personal_notes,remarks,auto_partial""",
            (segment["segment_id"],user_id,state,percent,seconds,active,notes,remarks))
        return effective_progress(segment,segment,cursor.fetchone(),now=now)
    finally:
        cursor.close()


def get_companion_preferences(conn, user_id):
    cursor=conn.cursor(dictionary=True)
    try:
        cursor.execute("SELECT calendar_settings,calendar_filters,schema_version FROM study_user_preferences WHERE user_id=%s",(user_id,))
        return cursor.fetchone() or {"calendar_settings":{},"calendar_filters":{},"schema_version":1}
    finally:
        cursor.close()


def save_companion_preferences(conn,user_id,settings=None,filters=None):
    cursor=conn.cursor(dictionary=True)
    try:
        cursor.execute("""INSERT INTO study_user_preferences(user_id,calendar_settings,calendar_filters)
          VALUES(%s,%s::jsonb,%s::jsonb) ON CONFLICT(user_id) DO UPDATE SET
          calendar_settings=study_user_preferences.calendar_settings || EXCLUDED.calendar_settings,
          calendar_filters=study_user_preferences.calendar_filters || EXCLUDED.calendar_filters,
          updated_at=CURRENT_TIMESTAMP RETURNING calendar_settings,calendar_filters,schema_version""",
          (user_id,json.dumps(settings or {}),json.dumps(filters or {})))
        return cursor.fetchone()
    finally:
        cursor.close()


def save_member_preferences(conn,plan_id,user_id,pinned=None,show_in_global=None):
    cursor=conn.cursor(dictionary=True)
    try:
        cursor.execute("""INSERT INTO study_plan_member_preferences(plan_id,user_id,pinned_at,show_in_global)
            VALUES(%s,%s,CASE WHEN %s::boolean THEN CURRENT_TIMESTAMP ELSE NULL END,COALESCE(%s::boolean,TRUE))
            ON CONFLICT(plan_id,user_id) DO UPDATE SET
                pinned_at=CASE WHEN %s::boolean IS NULL THEN study_plan_member_preferences.pinned_at
                    WHEN %s::boolean THEN COALESCE(study_plan_member_preferences.pinned_at,CURRENT_TIMESTAMP) ELSE NULL END,
                show_in_global=COALESCE(%s::boolean,study_plan_member_preferences.show_in_global),
                updated_at=CURRENT_TIMESTAMP
            RETURNING plan_id,user_id,pinned_at,show_in_global""",
            (plan_id,user_id,pinned,show_in_global,pinned,pinned,show_in_global))
        return cursor.fetchone()
    finally:
        cursor.close()


def set_block_lock(conn,block_id,user_id,locked):
    cursor=conn.cursor(dictionary=True)
    try:
        cursor.execute("""UPDATE study_blocks SET locked=%s,locked_by=CASE WHEN %s::boolean THEN %s::integer ELSE NULL END,
          locked_at=CASE WHEN %s::boolean THEN CURRENT_TIMESTAMP ELSE NULL END,version=version+1
          WHERE block_id=%s AND archived_at IS NULL RETURNING block_id,locked,version""",
          (locked,locked,user_id,locked,block_id))
        return cursor.fetchone()
    finally: cursor.close()


def set_segment_lock(conn,segment_id,user_id,locked):
    cursor=conn.cursor(dictionary=True)
    try:
        cursor.execute("""SELECT b.block_id,b.locked FROM study_blocks b JOIN study_block_segments s ON b.block_id=s.block_id
          WHERE s.segment_id=%s AND b.archived_at IS NULL AND s.archived_at IS NULL FOR UPDATE OF b,s""",(segment_id,))
        parent=cursor.fetchone()
        if not parent or parent["locked"]:raise CompanionConflict("Unlock the parent block first.")
        cursor.execute("""UPDATE study_block_segments SET locked=%s,locked_by=CASE WHEN %s::boolean THEN %s::integer ELSE NULL END,
          locked_at=CASE WHEN %s::boolean THEN CURRENT_TIMESTAMP ELSE NULL END WHERE segment_id=%s
          RETURNING segment_id,locked""",(locked,locked,user_id,locked,segment_id))
        result=cursor.fetchone()
        cursor.execute("UPDATE study_blocks SET version=version+1 WHERE block_id=%s",(parent["block_id"],))
        return result
    finally:cursor.close()


def calendar_summary(blocks, now=None):
    """Derive dashboard + week analytics from the same user-scoped rows."""
    now = _aware(now) or datetime.now(timezone.utc)
    stats = {"planned":0,"actual":0,"complete":0,"count":0,"due":0,"upcoming":0,"partial":0,"skipped":0,
        "inprogress":0,"mocks":0,"scores":[],"days":{}}
    for block in blocks:
        for seg in block["segments"]:
            if seg["mode"]=="break" or seg.get("activity_type")=="Breaks":continue
            track=seg.get("track") or effective_progress(block,seg,now=now)
            state=track["state_code"]
            duration=seg["end_minute"]-seg["start_minute"]
            actual=round(track.get("seconds",0)/60)
            day=stats["days"].setdefault(block["block_date"],{"date":block["block_date"],"planned":0,"actual":0})
            day["planned"]+=duration;day["actual"]+=actual
            stats["count"]+=1;stats["planned"]+=duration;stats["actual"]+=actual
            if state in ("scheduled","rescheduled") and plan_time(block,seg["start_minute"])>now:stats["upcoming"]+=1
            else:stats["due"]+=1
            if state=="completed":stats["complete"]+=1
            if state=="partial":stats["partial"]+=1
            if state=="skipped":stats["skipped"]+=1
            if state=="in_progress":stats["inprogress"]+=1
            result=(seg.get("mock_run") or {}).get("result")
            if result:stats["mocks"]+=1;stats["scores"].append(result)
    stats["percent"]=round(100*stats["complete"]/stats["due"]) if stats["due"] else 0
    stats["days"]=[stats["days"][key] for key in sorted(stats["days"])]
    return stats
