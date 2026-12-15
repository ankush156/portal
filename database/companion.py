"""
Database helpers for the Companion collaborative study planner.
Supports PostgreSQL (Supabase) and MySQL.
"""

import json
import secrets
import uuid
from typing import Optional

from database.database import bulk_execute_values, is_postgres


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
            """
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
            FROM study_plans sp
            JOIN study_plan_members spm ON spm.plan_id = sp.plan_id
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
            WHERE plan_id IN ({placeholders})
            GROUP BY plan_id
            """,
            tuple(plan_ids),
        )
        counts_by_plan = {r["plan_id"]: int(r["cnt"]) for r in cursor.fetchall()}

        for p in plans:
            p["members"] = members_by_plan.get(p["plan_id"], [])
            p["block_count"] = counts_by_plan.get(p["plan_id"], 0)
            p["notes"] = p.get("notes") or ""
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
    clean_invite_role = "editor" if invite_role == "editor" else "viewer"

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
    clean_role = "editor" if role == "editor" else "viewer"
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

        role = plan["invite_role"] if plan["invite_role"] in ("editor", "viewer") else "viewer"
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
    if invite_role in ("editor", "viewer"):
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


def get_plan_blocks(conn, plan_id: str, start_date: str, end_date: str) -> list[dict]:
    """Returns blocks with ordered child segments (1..N) for the requested date range."""
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(
            """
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
                u.username AS creator_username,
                u.name AS creator_name
            FROM study_blocks sb
            JOIN users u ON u.user_id = sb.created_by
            WHERE sb.plan_id = %s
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
                mt.mock_name
            FROM study_block_segments sbs
            LEFT JOIN mock_tests mt ON mt.mock_test_id = sbs.mock_test_id
            WHERE sbs.block_id IN ({placeholders})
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
                }
            )

        for b in blocks:
            b["block_date"] = str(b["block_date"])
            b["start_minute"] = int(b["start_minute"])
            b["end_minute"] = int(b["end_minute"])
            if b.get("updated_at"):
                b["updated_at"] = b["updated_at"].isoformat()
            b["segments"] = segs_by_block.get(b["block_id"], [])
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
            """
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
            """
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


def update_study_block(
    conn,
    block_id: str,
    title: str,
    block_date: str,
    start_minute: int,
    end_minute: int,
    color: str,
    segments: list[dict],
) -> None:
    cursor = conn.cursor()
    try:
        cursor.execute(
            """
            UPDATE study_blocks
            SET title = %s,
                block_date = %s,
                start_minute = %s,
                end_minute = %s,
                color = %s,
                updated_at = CURRENT_TIMESTAMP
            WHERE block_id = %s
            """,
            (title, block_date, start_minute, end_minute, color, block_id),
        )
        cursor.execute("DELETE FROM study_block_segments WHERE block_id = %s", (block_id,))
        _insert_segments(conn, cursor, block_id, segments)
    finally:
        cursor.close()


def _insert_segments(conn, cursor, block_id: str, segments: list[dict]) -> None:
    rows = []
    for idx, seg in enumerate(segments, start=1):
        cfg = seg.get("question_config")
        cfg_json = json.dumps(cfg) if isinstance(cfg, (dict, list)) else (cfg if isinstance(cfg, str) else None)
        rows.append(
            (
                str(uuid.uuid4()),
                block_id,
                idx,
                seg["mode"],
                seg["title"],
                seg["start_minute"],
                seg["end_minute"],
                seg.get("mock_test_id"),
                seg.get("notes") or None,
                cfg_json,
            )
        )
    bulk_execute_values(
        conn,
        cursor,
        pg_sql="""
            INSERT INTO study_block_segments
                (segment_id, block_id, position, mode, title, start_minute, end_minute, mock_test_id, notes, question_config)
            VALUES %s
        """,
        mysql_sql="""
            INSERT INTO study_block_segments
                (segment_id, block_id, position, mode, title, start_minute, end_minute, mock_test_id, notes, question_config)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        """,
        rows=rows,
    )


def get_block_by_id(conn, block_id: str) -> Optional[dict]:
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(
            "SELECT block_id, plan_id, created_by, title, block_date, start_minute, end_minute, color FROM study_blocks WHERE block_id = %s",
            (block_id,),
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
    cursor = conn.cursor()
    try:
        cursor.execute("DELETE FROM study_blocks WHERE block_id = %s", (block_id,))
    finally:
        cursor.close()


def get_segment_with_plan(conn, segment_id: str) -> Optional[dict]:
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(
            """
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
                sp.timezone
            FROM study_block_segments sbs
            JOIN study_blocks sb ON sb.block_id = sbs.block_id
            JOIN study_plans sp ON sp.plan_id = sb.plan_id
            WHERE sbs.segment_id = %s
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
            if is_postgres()
            else "ta.started_at >= DATE_SUB(CURDATE(), INTERVAL 1 DAY) AND ta.started_at < CURDATE()"
        )
        params: list = [user_id]
        subj_sql = ""
        if subject_id and str(subject_id).strip().lower() not in ("", "all"):
            subj_sql = " AND q.subject_id = %s"
            params.append(subject_id.strip())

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
    rand_fn = "RANDOM()" if is_postgres() else "RAND()"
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
                diff = (b.get("difficulty") or "").strip().lower()
                if diff in ("easy", "medium", "hard"):
                    conds.append("LOWER(difficulty) = %s")
                    params.append(diff)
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
