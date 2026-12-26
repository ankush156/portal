"""
Companion collaborative study planner API routes.
"""

from datetime import date, datetime, timedelta, timezone
from typing import Any, Literal, Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from auth import get_current_user
from database.companion import (
    CompanionConflict,
    get_block_segment_ids,
    create_plan_task,
    create_study_block,
    create_study_plan,
    delete_plan_task,
    delete_study_block,
    delete_study_plan,
    find_cross_plan_conflicts,
    find_user_by_identifier,
    get_block_by_id,
    get_companion_mock_tests,
    get_other_plans_busy_blocks,
    get_plan_blocks,
    get_plan_members,
    get_plan_membership,
    get_plan_tasks,
    get_segment_with_plan,
    get_user_plans,
    get_yesterday_wrong_questions,
    join_plan_by_invite_code,
    remove_plan_member,
    resolve_composed_questions,
    update_plan_notes,
    update_plan_settings,
    update_plan_task,
    update_study_block,
    upsert_plan_member,
)
from database.database import get_db_connection
from database.mock_tests import get_mock_test_question_ids
from database.tests import create_test, insert_test_questions

router = APIRouter(prefix="/api/companion", tags=["companion"])


def _now_in_tz(tz_name: str) -> datetime:
    try:
        return datetime.now(ZoneInfo(tz_name or "Asia/Kolkata"))
    except Exception:
        # Windows without tzdata package: fallback to IST (+05:30) for Asia/Kolkata, else UTC
        if (tz_name or "Asia/Kolkata") == "Asia/Kolkata":
            return datetime.now(timezone(timedelta(hours=5, minutes=30)))
        return datetime.now(timezone.utc)


def _fmt_minute(m: int) -> str:
    if m >= 1440:
        return "12:00 AM"
    h24 = (m // 60) % 24
    mins = m % 60
    suffix = "PM" if h24 >= 12 else "AM"
    h12 = 12 if h24 % 12 == 0 else h24 % 12
    return f"{h12}:{mins:02d} {suffix}"


class CreatePlanRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    timezone: str = "Asia/Kolkata"
    invite_role: Literal["editor", "viewer"] = "viewer"


class UpdatePlanRequest(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=255)
    invite_role: Optional[Literal["editor", "viewer"]] = None
    timezone: Optional[str] = None


class SegmentInput(BaseModel):
    segment_id: Optional[str] = Field(None, max_length=36)
    mode: Literal["study", "mock"]
    title: str = Field(..., min_length=1, max_length=255)
    start_minute: int = Field(..., ge=0, lt=1440)
    end_minute: int = Field(..., gt=0, le=1440)
    mock_test_id: Optional[str] = None
    notes: Optional[str] = Field(None, max_length=5000)
    question_config: Optional[dict[str, Any]] = None


class SaveBlockRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    block_date: date
    start_minute: int = Field(..., ge=0, lt=1440)
    end_minute: int = Field(..., gt=0, le=1440)
    color: Literal["green", "blue", "purple", "amber"] = "green"
    segments: list[SegmentInput] = Field(..., min_length=1, max_length=20)
    allow_overlap: bool = False
    expected_version: Optional[int] = Field(None, ge=1)


class InviteMemberRequest(BaseModel):
    identifier: str = Field(..., min_length=1, max_length=255)
    role: Literal["editor", "viewer"] = "viewer"


class UpdateMemberRoleRequest(BaseModel):
    role: Literal["editor", "viewer"]


def _validate_block_payload(conn, payload: SaveBlockRequest) -> list[dict]:
    if payload.start_minute >= payload.end_minute:
        raise HTTPException(status_code=400, detail="End time must be after start time.")
    if len(payload.segments) > 20:
        raise HTTPException(status_code=400, detail="A block can contain at most 20 sub-activities.")

    segs = payload.segments
    if segs[0].start_minute != payload.start_minute or segs[-1].end_minute != payload.end_minute:
        raise HTTPException(
            status_code=400,
            detail="Sub-activities must cover the exact start and end time of the parent block.",
        )

    for idx in range(len(segs) - 1):
        if segs[idx].end_minute != segs[idx + 1].start_minute:
            raise HTTPException(
                status_code=400,
                detail=f"Sub-activity {idx + 1} end time must match Sub-activity {idx + 2} start time.",
            )

    cursor = conn.cursor()
    try:
        validated: list[dict] = []
        for seg in segs:
            if seg.start_minute >= seg.end_minute:
                raise HTTPException(status_code=400, detail="Each sub-activity must have positive duration.")
            mock_id = (seg.mock_test_id or "").strip() or None
            seg_title = seg.title.strip()[:255]
            q_cfg = seg.question_config if isinstance(seg.question_config, dict) else None
            if seg.mode == "mock":
                if mock_id:
                    cursor.execute(
                        "SELECT mock_name FROM mock_tests WHERE mock_test_id = %s AND is_active = TRUE",
                        (mock_id,),
                    )
                    row = cursor.fetchone()
                    if not row:
                        raise HTTPException(status_code=404, detail="Selected Mock Test was not found.")
                    if not seg_title:
                        seg_title = row[0]
                elif not q_cfg:
                    raise HTTPException(
                        status_code=400,
                        detail="Please select a Mock Test or configure questions for Mock Test sub-activity.",
                    )
            else:
                mock_id = None
                q_cfg = None
            validated.append(
                {
                    **({"segment_id": seg.segment_id} if "segment_id" in seg.model_fields_set else {}),
                    "mode": seg.mode,
                    "title": seg_title,
                    "start_minute": seg.start_minute,
                    "end_minute": seg.end_minute,
                    "mock_test_id": mock_id,
                    "notes": (seg.notes or "").strip() or None,
                    "question_config": q_cfg,
                }
            )
        return validated
    finally:
        cursor.close()


@router.get("/plans")
def list_plans(current_user: dict = Depends(get_current_user)):
    uid = current_user["user_id"]
    with get_db_connection() as conn:
        plans = get_user_plans(conn, uid)
        if not plans:
            create_study_plan(conn, owner_id=uid, title="My Study Plan")
            conn.commit()
            plans = get_user_plans(conn, uid)
        mock_tests = get_companion_mock_tests(conn, uid)
    return {"plans": plans, "mock_tests": mock_tests}


@router.get("/yesterday-wrong")
def preview_yesterday_wrong(
    subject_id: Optional[str] = Query(None),
    limit: int = Query(10, ge=1, le=200),
    current_user: dict = Depends(get_current_user),
):
    with get_db_connection() as conn:
        res = get_yesterday_wrong_questions(conn, current_user["user_id"], subject_id=subject_id, limit=limit)
    return res


@router.post("/plans")
def create_plan(payload: CreatePlanRequest, current_user: dict = Depends(get_current_user)):
    uid = current_user["user_id"]
    with get_db_connection() as conn:
        plan = create_study_plan(
            conn,
            owner_id=uid,
            title=payload.title,
            timezone=payload.timezone,
            invite_role=payload.invite_role,
        )
        conn.commit()
        plans = get_user_plans(conn, uid)
    created = next((p for p in plans if p["plan_id"] == plan["plan_id"]), plan)
    return {"plan": created}


@router.patch("/plans/{plan_id}")
def edit_plan(plan_id: str, payload: UpdatePlanRequest, current_user: dict = Depends(get_current_user)):
    uid = current_user["user_id"]
    with get_db_connection() as conn:
        membership = get_plan_membership(conn, plan_id, uid)
        if not membership:
            raise HTTPException(status_code=404, detail="Study plan not found.")
        if membership["role"] != "owner":
            raise HTTPException(status_code=403, detail="Only the plan owner can update plan settings.")
        update_plan_settings(
            conn,
            plan_id,
            title=payload.title,
            invite_role=payload.invite_role,
            timezone=payload.timezone,
        )
        conn.commit()
    return {"success": True}


@router.delete("/plans/{plan_id}")
def remove_plan(plan_id: str, current_user: dict = Depends(get_current_user)):
    uid = current_user["user_id"]
    with get_db_connection() as conn:
        membership = get_plan_membership(conn, plan_id, uid)
        if not membership:
            raise HTTPException(status_code=404, detail="Study plan not found.")
        if membership["role"] != "owner":
            raise HTTPException(status_code=403, detail="Only the plan owner can delete this study plan.")
        delete_study_plan(conn, plan_id)
        conn.commit()
    return {"success": True}


@router.get("/plans/{plan_id}/blocks")
def list_blocks(
    plan_id: str,
    start_date: date = Query(...),
    end_date: date = Query(...),
    current_user: dict = Depends(get_current_user),
):
    uid = current_user["user_id"]
    if end_date < start_date:
        raise HTTPException(status_code=400, detail="end_date must be >= start_date.")

    with get_db_connection() as conn:
        membership = get_plan_membership(conn, plan_id, uid)
        if not membership:
            raise HTTPException(status_code=404, detail="Study plan not found.")
        s_str = start_date.isoformat()
        e_str = end_date.isoformat()
        blocks = get_plan_blocks(conn, plan_id, s_str, e_str)
        busy_blocks = get_other_plans_busy_blocks(conn, uid, plan_id, s_str, e_str)
        notes = membership.get("notes") or ""
        tasks = get_plan_tasks(conn, plan_id)

    return {
        "role": membership["role"],
        "timezone": membership["timezone"],
        "blocks": blocks,
        "busy_blocks": busy_blocks,
        "notes": notes,
        "tasks": tasks,
    }


@router.post("/plans/{plan_id}/blocks")
def add_block(plan_id: str, payload: SaveBlockRequest, current_user: dict = Depends(get_current_user)):
    uid = current_user["user_id"]
    with get_db_connection() as conn:
        membership = get_plan_membership(conn, plan_id, uid)
        if not membership:
            raise HTTPException(status_code=404, detail="Study plan not found.")
        if membership["role"] not in ("owner", "editor"):
            raise HTTPException(status_code=403, detail="View-only members cannot add blocks.")

        segments = _validate_block_payload(conn, payload)
        date_str = payload.block_date.isoformat()

        if not payload.allow_overlap:
            conflicts = find_cross_plan_conflicts(
                conn, uid, plan_id, date_str, payload.start_minute, payload.end_minute
            )
            if conflicts:
                c = conflicts[0]
                raise HTTPException(
                    status_code=409,
                    detail=(
                        f"Time conflict with '{c['title']}' in plan '{c['plan_title']}' "
                        f"({_fmt_minute(c['start_minute'])} – {_fmt_minute(c['end_minute'])})."
                    ),
                )

        block_id = create_study_block(
            conn,
            plan_id=plan_id,
            created_by=uid,
            title=payload.title.strip()[:255],
            block_date=date_str,
            start_minute=payload.start_minute,
            end_minute=payload.end_minute,
            color=payload.color,
            segments=segments,
        )
        conn.commit()
        segment_ids = get_block_segment_ids(conn, block_id)
    return {"block_id": block_id, "segment_ids": segment_ids, "version": 1}


@router.put("/blocks/{block_id}")
def edit_block(block_id: str, payload: SaveBlockRequest, current_user: dict = Depends(get_current_user)):
    uid = current_user["user_id"]
    with get_db_connection() as conn:
        existing = get_block_by_id(conn, block_id)
        if not existing:
            raise HTTPException(status_code=404, detail="Study block not found.")
        membership = get_plan_membership(conn, existing["plan_id"], uid)
        if not membership or membership["role"] not in ("owner", "editor"):
            raise HTTPException(status_code=403, detail="You do not have permission to edit this block.")

        segments = _validate_block_payload(conn, payload)
        date_str = payload.block_date.isoformat()

        if not payload.allow_overlap:
            conflicts = find_cross_plan_conflicts(
                conn, uid, existing["plan_id"], date_str, payload.start_minute, payload.end_minute
            )
            if conflicts:
                c = conflicts[0]
                raise HTTPException(
                    status_code=409,
                    detail=(
                        f"Time conflict with '{c['title']}' in plan '{c['plan_title']}' "
                        f"({_fmt_minute(c['start_minute'])} – {_fmt_minute(c['end_minute'])})."
                    ),
                )

        try:
            updated = update_study_block(
                conn,
                block_id=block_id,
                title=payload.title.strip()[:255],
                block_date=date_str,
                start_minute=payload.start_minute,
                end_minute=payload.end_minute,
                color=payload.color,
                segments=segments,
                expected_version=payload.expected_version,
            )
            conn.commit()
        except CompanionConflict as exc:
            conn.rollback()
            raise HTTPException(status_code=409, detail=str(exc)) from exc
    return {"success": True, "block_id": block_id, **updated}


@router.delete("/blocks/{block_id}")
def remove_block(block_id: str, current_user: dict = Depends(get_current_user)):
    uid = current_user["user_id"]
    with get_db_connection() as conn:
        existing = get_block_by_id(conn, block_id)
        if not existing:
            raise HTTPException(status_code=404, detail="Study block not found.")
        membership = get_plan_membership(conn, existing["plan_id"], uid)
        if not membership or membership["role"] not in ("owner", "editor"):
            raise HTTPException(status_code=403, detail="You do not have permission to delete this block.")
        try:
            delete_study_block(conn, block_id)
            conn.commit()
        except CompanionConflict as exc:
            conn.rollback()
            raise HTTPException(status_code=409, detail=str(exc)) from exc
    return {"success": True}


@router.get("/plans/{plan_id}/members")
def list_members(plan_id: str, current_user: dict = Depends(get_current_user)):
    uid = current_user["user_id"]
    with get_db_connection() as conn:
        membership = get_plan_membership(conn, plan_id, uid)
        if not membership:
            raise HTTPException(status_code=404, detail="Study plan not found.")
        members = get_plan_members(conn, plan_id)
    return {
        "members": members,
        "my_role": membership["role"],
        "invite_code": membership["invite_code"] if membership["role"] == "owner" else None,
        "invite_role": membership["invite_role"],
    }


@router.post("/plans/{plan_id}/members")
def invite_member(plan_id: str, payload: InviteMemberRequest, current_user: dict = Depends(get_current_user)):
    uid = current_user["user_id"]
    with get_db_connection() as conn:
        membership = get_plan_membership(conn, plan_id, uid)
        if not membership:
            raise HTTPException(status_code=404, detail="Study plan not found.")
        if membership["role"] != "owner":
            raise HTTPException(status_code=403, detail="Only the plan owner can invite collaborators.")

        target = find_user_by_identifier(conn, payload.identifier)
        if not target:
            raise HTTPException(
                status_code=404,
                detail="No user found with that username or email. Ask them to sign up first or send the invite link.",
            )
        if target["user_id"] == uid:
            raise HTTPException(status_code=400, detail="You are already the owner of this plan.")

        upsert_plan_member(conn, plan_id, target["user_id"], payload.role)
        conn.commit()
        members = get_plan_members(conn, plan_id)
    return {"members": members}


@router.patch("/plans/{plan_id}/members/{member_user_id}")
def update_member_role(
    plan_id: str,
    member_user_id: int,
    payload: UpdateMemberRoleRequest,
    current_user: dict = Depends(get_current_user),
):
    uid = current_user["user_id"]
    with get_db_connection() as conn:
        membership = get_plan_membership(conn, plan_id, uid)
        if not membership:
            raise HTTPException(status_code=404, detail="Study plan not found.")
        if membership["role"] != "owner":
            raise HTTPException(status_code=403, detail="Only the plan owner can change permissions.")
        if member_user_id == uid:
            raise HTTPException(status_code=400, detail="Owner role cannot be changed.")

        upsert_plan_member(conn, plan_id, member_user_id, payload.role)
        conn.commit()
        members = get_plan_members(conn, plan_id)
    return {"members": members}


@router.delete("/plans/{plan_id}/members/{member_user_id}")
def delete_member(plan_id: str, member_user_id: int, current_user: dict = Depends(get_current_user)):
    uid = current_user["user_id"]
    with get_db_connection() as conn:
        membership = get_plan_membership(conn, plan_id, uid)
        if not membership:
            raise HTTPException(status_code=404, detail="Study plan not found.")
        if membership["role"] != "owner" and member_user_id != uid:
            raise HTTPException(status_code=403, detail="Only the plan owner can remove collaborators.")
        if not remove_plan_member(conn, plan_id, member_user_id):
            raise HTTPException(status_code=400, detail="Cannot remove the plan owner.")
        conn.commit()
        members = get_plan_members(conn, plan_id)
    return {"members": members}


@router.post("/join/{invite_code}")
def join_by_code(invite_code: str, current_user: dict = Depends(get_current_user)):
    uid = current_user["user_id"]
    with get_db_connection() as conn:
        joined = join_plan_by_invite_code(conn, invite_code, uid)
        if not joined:
            raise HTTPException(status_code=404, detail="Invalid or expired invite link.")
        conn.commit()
    return {"plan": joined}


@router.post("/segments/{segment_id}/start-mock")
def start_scheduled_mock(segment_id: str, current_user: dict = Depends(get_current_user)):
    """
    Starts a scheduled Mock Test segment ONLY during its exact scheduled time window.
    """
    uid = current_user["user_id"]
    with get_db_connection() as conn:
        seg = get_segment_with_plan(conn, segment_id)
        if not seg:
            raise HTTPException(status_code=404, detail="Study segment not found.")

        membership = get_plan_membership(conn, seg["plan_id"], uid)
        if not membership:
            raise HTTPException(status_code=403, detail="You do not have access to this study plan.")

        if seg["mode"] != "mock" or (not seg.get("mock_test_id") and not seg.get("question_config")):
            raise HTTPException(status_code=400, detail="This segment is not linked to a Mock Test.")

        now_local = _now_in_tz(seg.get("timezone") or "Asia/Kolkata")
        today_str = now_local.date().isoformat()
        now_minute = now_local.hour * 60 + now_local.minute
        sched_date = seg["block_date"]

        if today_str < sched_date or (today_str == sched_date and now_minute < seg["start_minute"]):
            raise HTTPException(
                status_code=403,
                detail=(
                    f"Mock Test is locked until {sched_date} at {_fmt_minute(seg['start_minute'])}. "
                    "It can only be attempted during its scheduled time window."
                ),
            )
        if today_str > sched_date or (today_str == sched_date and now_minute >= seg["end_minute"]):
            raise HTTPException(
                status_code=403,
                detail=(
                    f"The scheduled Mock Test window ({_fmt_minute(seg['start_minute'])} – "
                    f"{_fmt_minute(seg['end_minute'])}) has ended."
                ),
            )

        try:
            mock_test_id = seg.get("mock_test_id")
            q_cfg = seg.get("question_config")
            question_ids = resolve_composed_questions(conn, uid, q_cfg) if isinstance(q_cfg, dict) else []
            if not question_ids and mock_test_id:
                question_ids = get_mock_test_question_ids(conn, mock_test_id, user_id=None)
            if not question_ids:
                raise HTTPException(status_code=404, detail="Linked Mock Test has no questions.")

            cursor = conn.cursor()
            subject_id = None
            if mock_test_id:
                cursor.execute("SELECT subject_id FROM mock_tests WHERE mock_test_id = %s", (mock_test_id,))
                row = cursor.fetchone()
                if row:
                    subject_id = row[0]
            if subject_id is None:
                cursor.execute("SELECT subject_id FROM questions WHERE question_id = %s", (question_ids[0],))
                qrow = cursor.fetchone()
                subject_id = qrow[0] if qrow else 1
            cursor.close()
            test_id = create_test(
                conn,
                subject_id=subject_id,
                sub_subject_id=None,
                topic_id=None,
                sub_topic_id=None,
                question_count=len(question_ids),
                mock_test_id=mock_test_id,
            )
            insert_test_questions(conn, test_id=test_id, question_ids=question_ids)
            conn.commit()
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Failed to start mock test: {exc}")

    return {"test_id": test_id, "next_attempt_no": 1}


class NotesUpdateRequest(BaseModel):
    notes: str = Field("", max_length=10000)


class CreateTaskRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=500)


class UpdateTaskRequest(BaseModel):
    is_done: bool


@router.put("/plans/{plan_id}/notes")
def save_notes(plan_id: str, payload: NotesUpdateRequest, current_user: dict = Depends(get_current_user)):
    uid = current_user["user_id"]
    with get_db_connection() as conn:
        membership = get_plan_membership(conn, plan_id, uid)
        if not membership:
            raise HTTPException(status_code=404, detail="Study plan not found.")
        if membership["role"] not in ("owner", "editor"):
            raise HTTPException(status_code=403, detail="View-only members cannot edit study notes.")
        update_plan_notes(conn, plan_id, payload.notes)
        conn.commit()
    return {"success": True}


@router.post("/plans/{plan_id}/tasks")
def add_task(plan_id: str, payload: CreateTaskRequest, current_user: dict = Depends(get_current_user)):
    uid = current_user["user_id"]
    with get_db_connection() as conn:
        membership = get_plan_membership(conn, plan_id, uid)
        if not membership:
            raise HTTPException(status_code=404, detail="Study plan not found.")
        if membership["role"] not in ("owner", "editor"):
            raise HTTPException(status_code=403, detail="View-only members cannot add tasks.")
        task = create_plan_task(conn, plan_id, uid, payload.text)
        conn.commit()
    return {"task": task}


@router.patch("/tasks/{task_id}")
def toggle_task(task_id: str, payload: UpdateTaskRequest, current_user: dict = Depends(get_current_user)):
    uid = current_user["user_id"]
    with get_db_connection() as conn:
        plan_id = update_plan_task(conn, task_id, payload.is_done)
        if not plan_id:
            raise HTTPException(status_code=404, detail="Task not found.")
        membership = get_plan_membership(conn, plan_id, uid)
        if not membership or membership["role"] not in ("owner", "editor"):
            conn.rollback()
            raise HTTPException(status_code=403, detail="You do not have permission to update this task.")
        conn.commit()
    return {"success": True}


@router.delete("/tasks/{task_id}")
def remove_task(task_id: str, current_user: dict = Depends(get_current_user)):
    uid = current_user["user_id"]
    with get_db_connection() as conn:
        plan_id = delete_plan_task(conn, task_id)
        if not plan_id:
            raise HTTPException(status_code=404, detail="Task not found.")
        membership = get_plan_membership(conn, plan_id, uid)
        if not membership or membership["role"] not in ("owner", "editor"):
            conn.rollback()
            raise HTTPException(status_code=403, detail="You do not have permission to delete this task.")
        conn.commit()
    return {"success": True}
