"""
Companion collaborative study planner API routes.
"""

from hashlib import sha256
from fastapi.routing import APIRoute
from fastapi.responses import Response
from datetime import date, datetime, timedelta, timezone
from typing import Any, Literal, Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Request, Header, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from database.companion_cache import calendar_read
from auth import get_current_user
from database.companion import (
    CompanionConflict,
    get_block_segment_ids,
    update_segment_progress,
    get_companion_preferences,
    save_companion_preferences,
    save_member_preferences,
    set_block_lock,
    set_segment_lock,
    calendar_summary,
    effective_progress,
    plan_time,
    get_backlog,
    create_backlog,
    schedule_backlog,
    dismiss_backlog,
    find_all_plan_conflicts,
    expand_recurrence,
    create_block_series,
    edit_series_scope,
    series_scope_blocks,
    snapshot_blocks,
    record_schedule_change,
    get_schedule_history,
    reverse_schedule_change,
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
    get_calendar_blocks,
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
from database.database import get_db_connection, is_postgres
from database.mock_tests import get_mock_test_question_ids
from database.companion_mock import claim_device, authorize_config, start_run, save_draft, finalize_due_runs
from database.companion_templates import list_templates,get_template,save_template,delete_template
from schemas.attempts import AttemptAnswerIn

class CompanionRoute(APIRoute):
    """Validate access and compute current private data before checking a polling validator."""
    def get_route_handler(self):
        handler = super().get_route_handler()
        if self.endpoint.__name__ not in {"list_blocks", "global_calendar", "companion_dashboard"}:
            return handler

        async def revalidate(request):
            response = await handler(request)
            if response.status_code != 200:
                return response
            tag = 'W/"' + sha256(response.body).hexdigest() + '"'
            headers = {"ETag": tag, "Cache-Control": "private, no-store"}
            if request.headers.get("if-none-match") == tag:
                return Response(status_code=304, headers=headers)
            response.headers.update(headers)
            return response

        return revalidate


router = APIRouter(prefix="/api/companion", tags=["companion"], route_class=CompanionRoute)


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
    invite_role: Literal["admin", "editor", "viewer"] = "viewer"


class UpdatePlanRequest(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=255)
    invite_role: Optional[Literal["admin", "editor", "viewer"]] = None
    timezone: Optional[str] = None


class SegmentInput(BaseModel):
    segment_id: Optional[str] = Field(None, max_length=36)
    mode: Literal["study", "mock", "break", "analysis", "custom"]
    title: str = Field(..., min_length=1, max_length=255)
    start_minute: int = Field(..., ge=0, lt=1440)
    end_minute: int = Field(..., gt=0, le=1440)
    mock_test_id: Optional[str] = None
    notes: Optional[str] = Field(None, max_length=5000)
    question_config: Optional[dict[str, Any]] = None
    subject_id: Optional[int] = Field(None, ge=1)
    activity_type: Optional[str] = Field(None,max_length=32)
    linked_mock_segment_id: Optional[str] = Field(None,max_length=36)
    auto_link: bool = True
    template_row_uid: Optional[str] = Field(None,max_length=80)
    assignee: Optional[int] = Field(None,ge=1)


class SaveBlockRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    block_date: date
    start_minute: int = Field(..., ge=0, lt=1440)
    end_minute: int = Field(..., gt=0, le=1440)
    color: Literal["green", "blue", "purple", "amber", "rose", "yellow"] = "green"
    notes: Optional[str] = Field(None,max_length=5000)
    template_id: Optional[str] = Field(None,max_length=36)
    segments: list[SegmentInput] = Field(..., min_length=1, max_length=20)
    allow_overlap: bool = False
    expected_version: Optional[int] = Field(None, ge=1)
    recurrence: Optional[dict[str, Any]] = None
    series_scope: Literal["one","next","all"] = "one"


class InviteMemberRequest(BaseModel):
    identifier: str = Field(..., min_length=1, max_length=255)
    role: Literal["admin", "editor", "viewer"] = "viewer"


class UpdateMemberRoleRequest(BaseModel):
    role: Literal["admin", "editor", "viewer"]


def _validate_block_payload(conn, payload: SaveBlockRequest, user_id: int, block_id=None, plan_id=None) -> list[dict]:
    template_rows={}
    if payload.template_id:
        _require_pg(conn)
        if not plan_id: raise HTTPException(status_code=400,detail="Template requires a study plan.")
        template_rows={r["uid"]:r for r in get_template(conn,plan_id,user_id,payload.template_id)["rows"]}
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
                previous = get_segment_with_plan(conn,seg.segment_id) if seg.segment_id and block_id else None
                if previous and previous["block_id"] != block_id:
                    previous = None
                if not previous and seg.template_row_uid: previous=template_rows.get(seg.template_row_uid)
                q_cfg = authorize_config(conn,user_id,mock_id,q_cfg,previous)
            else:
                mock_id = None
                q_cfg = None
            if seg.linked_mock_segment_id:
                linked = get_segment_with_plan(conn, seg.linked_mock_segment_id)
                if seg.mode != "analysis" or not linked or linked["mode"] != "mock" or not get_plan_membership(conn,linked["plan_id"],user_id):
                    raise HTTPException(status_code=403,detail="Linked mock is not available to this account.")
            if seg.assignee and (not plan_id or not get_plan_membership(conn,plan_id,seg.assignee)):
                raise HTTPException(status_code=400,detail="Assigned member is not part of this plan.")
            validated.append(
                {
                    **{k:getattr(seg,k) for k in ("segment_id","subject_id","activity_type","linked_mock_segment_id","auto_link") if k in seg.model_fields_set},
                    **({"assignee_user_id":seg.assignee} if "assignee" in seg.model_fields_set else {}),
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
        if membership["role"] not in ("owner","admin"):
            raise HTTPException(status_code=403, detail="You cannot update plan settings.")
        if membership["role"]!="owner" and payload.invite_role=="admin":
            raise HTTPException(status_code=403,detail="Only the owner can grant admin invitations.")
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
    request: Request = None,
):
    uid = current_user["user_id"]
    if end_date < start_date:
        raise HTTPException(status_code=400, detail="end_date must be >= start_date.")

    with get_db_connection() as conn:
        if is_postgres(conn): finalize_due_runs(conn,uid)
        membership = get_plan_membership(conn, plan_id, uid)
        if not membership:
            raise HTTPException(status_code=404, detail="Study plan not found.")
        s_str = start_date.isoformat()
        e_str = end_date.isoformat()
        blocks = calendar_read(request, conn, [plan_id], s_str, e_str, uid)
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
        if membership["role"] not in ("owner", "admin", "editor"):
            raise HTTPException(status_code=403, detail="View-only members cannot add blocks.")

        segments = _validate_block_payload(conn, payload, uid, plan_id=plan_id)
        date_str = payload.block_date.isoformat()

        if payload.recurrence and payload.recurrence.get("mode","none")!="none":
            _require_pg(conn)
            try:
                series=create_block_series(conn,plan_id,uid,payload.title.strip(),date_str,payload.start_minute,
                    payload.end_minute,payload.color,segments,payload.recurrence,payload.allow_overlap,notes=payload.notes)
                first_id=series["block_ids"][0]
                change_id=record_schedule_change(conn,plan_id,uid,"series",{"blocks":[]},snapshot_blocks(conn,series["block_ids"]))
                conn.commit()
                return {**series,"block_id":first_id,"segment_ids":get_block_segment_ids(conn,first_id),"version":1,"change_id":change_id}
            except (CompanionConflict,ValueError,OverflowError,KeyError) as exc:
                conn.rollback()
                raise HTTPException(status_code=409 if isinstance(exc,CompanionConflict) else 400,detail=str(exc)) from exc
        if not payload.allow_overlap:
            conflicts = (find_all_plan_conflicts(conn,uid,None,date_str,payload.start_minute,payload.end_minute)
                if is_postgres(conn) else find_cross_plan_conflicts(conn,uid,plan_id,date_str,payload.start_minute,payload.end_minute))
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
            notes=payload.notes,
        )
        change_id=record_schedule_change(conn,plan_id,uid,"create",{"blocks":[]},snapshot_blocks(conn,[block_id])) if is_postgres(conn) else None
        conn.commit()
        segment_ids = get_block_segment_ids(conn, block_id)
    return {"block_id": block_id, "segment_ids": segment_ids, "version": 1, "change_id":change_id}


@router.put("/blocks/{block_id}")
def edit_block(block_id: str, payload: SaveBlockRequest, current_user: dict = Depends(get_current_user)):
    uid = current_user["user_id"]
    with get_db_connection() as conn:
        existing = get_block_by_id(conn, block_id)
        if not existing:
            raise HTTPException(status_code=404, detail="Study block not found.")
        membership = get_plan_membership(conn, existing["plan_id"], uid)
        if not membership or membership["role"] not in ("owner", "admin", "editor"):
            raise HTTPException(status_code=403, detail="You do not have permission to edit this block.")

        segments = _validate_block_payload(conn, payload, uid, block_id, plan_id=existing["plan_id"])
        date_str = payload.block_date.isoformat()

        if payload.series_scope!="one":
            _require_pg(conn)
            try:
                targets=series_scope_blocks(conn,block_id,payload.series_scope)
                ids=[t["block_id"] for t in targets]
                before=snapshot_blocks(conn,ids)
                result=edit_series_scope(conn,block_id,payload.series_scope,uid,payload.title.strip(),date_str,
                    payload.start_minute,payload.end_minute,payload.color,segments,payload.expected_version,payload.allow_overlap,notes=payload.notes)
                change_id=record_schedule_change(conn,existing["plan_id"],uid,"series",before,snapshot_blocks(conn,ids))
                conn.commit()
                return {"success":True,"block_id":block_id,"change_id":change_id,**result}
            except CompanionConflict as exc:
                conn.rollback();raise HTTPException(status_code=409,detail=str(exc)) from exc
        if not payload.allow_overlap:
            conflicts = (find_all_plan_conflicts(conn,uid,block_id,date_str,payload.start_minute,payload.end_minute)
                if is_postgres(conn) else find_cross_plan_conflicts(conn,uid,existing["plan_id"],date_str,payload.start_minute,payload.end_minute))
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
            if is_postgres(conn):
                targets=series_scope_blocks(conn,block_id,"one")  # take row lock before capturing before-image
                before=snapshot_blocks(conn,[block_id])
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
                notes=payload.notes,
            )
            if payload.recurrence and payload.recurrence.get("mode","none")!="none":
                from database.companion import repeat_existing_block
                _require_pg(conn)
                try:
                    result = repeat_existing_block(
                        conn, block_id, uid, payload.recurrence,
                        allow_overlap=payload.allow_overlap, original_snapshot=before,
                    )
                except (ValueError, OverflowError, KeyError) as exc:
                    conn.rollback()
                    raise HTTPException(status_code=400, detail=str(exc)) from exc
                conn.commit()
                return {"success": True, "block_id": block_id, **result}
            change_id=record_schedule_change(conn,existing["plan_id"],uid,"update",before,snapshot_blocks(conn,[block_id])) if is_postgres(conn) else None
            conn.commit()
        except CompanionConflict as exc:
            conn.rollback()
            raise HTTPException(status_code=409, detail=str(exc)) from exc
    return {"success": True, "block_id": block_id, "change_id":change_id, **updated}


@router.delete("/blocks/{block_id}")
def remove_block(block_id: str, scope: Literal["one","next","all"]=Query("one"),
                 current_user: dict = Depends(get_current_user), expected_version: Optional[int] = None):
    uid = current_user["user_id"]
    with get_db_connection() as conn:
        existing = get_block_by_id(conn, block_id)
        if not existing:
            raise HTTPException(status_code=404, detail="Study block not found.")
        membership = get_plan_membership(conn, existing["plan_id"], uid)
        if not membership or membership["role"] not in ("owner", "admin", "editor"):
            raise HTTPException(status_code=403, detail="You do not have permission to delete this block.")
        try:
            ids=[block_id]
            if is_postgres(conn):
                targets = series_scope_blocks(conn,block_id,scope)
                if expected_version is not None and not any(
                    row["block_id"] == block_id and row["version"] == expected_version for row in targets
                ):
                    raise CompanionConflict("This block has changed. Reload before deleting it.")
                ids = [b["block_id"] for b in targets]
                before=snapshot_blocks(conn,ids)
            for bid in ids:delete_study_block(conn,bid)
            change_id=record_schedule_change(conn,existing["plan_id"],uid,"delete",before,snapshot_blocks(conn,ids)) if is_postgres(conn) else None
            conn.commit()
        except CompanionConflict as exc:
            conn.rollback()
            raise HTTPException(status_code=409, detail=str(exc)) from exc
    return {"success": True,"change_id":change_id}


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
        "invite_code": membership["invite_code"] if membership["role"] in ("owner","admin") else None,
        "invite_role": membership["invite_role"],
    }


@router.post("/plans/{plan_id}/members")
def invite_member(plan_id: str, payload: InviteMemberRequest, current_user: dict = Depends(get_current_user)):
    uid = current_user["user_id"]
    with get_db_connection() as conn:
        membership = get_plan_membership(conn, plan_id, uid)
        if not membership:
            raise HTTPException(status_code=404, detail="Study plan not found.")
        if membership["role"] not in ("owner","admin"):
            raise HTTPException(status_code=403, detail="You cannot invite collaborators.")
        if membership["role"]!="owner" and payload.role=="admin":
            raise HTTPException(status_code=403, detail="Only the owner can grant admin access.")

        target = find_user_by_identifier(conn, payload.identifier)
        if not target:
            raise HTTPException(
                status_code=404,
                detail="No user found with that username or email. Ask them to sign up first or send the invite link.",
            )
        if target["user_id"] == uid:
            raise HTTPException(status_code=400, detail="You are already the owner of this plan.")

        existing_target = get_plan_membership(conn,plan_id,target["user_id"])
        if existing_target and (existing_target["role"]=="owner" or membership["role"]=="admin" and existing_target["role"]=="admin"):
            raise HTTPException(status_code=403,detail="Cannot change a protected member's role.")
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
        if membership["role"] not in ("owner","admin"):
            raise HTTPException(status_code=403, detail="You cannot change permissions.")
        target = get_plan_membership(conn,plan_id,member_user_id)
        if not target:
            raise HTTPException(status_code=404,detail="Member not found.")
        if target["role"]=="owner" or membership["role"]=="admin" and (target["role"]=="admin" or payload.role=="admin"):
            raise HTTPException(status_code=403,detail="Only the owner can manage admins.")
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
        target = get_plan_membership(conn,plan_id,member_user_id)
        if not target:
            raise HTTPException(status_code=404,detail="Member not found.")
        if member_user_id != uid and (membership["role"] not in ("owner","admin") or membership["role"]=="admin" and target["role"]=="admin"):
            raise HTTPException(status_code=403, detail="You cannot remove this collaborator.")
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


@router.post("/segments/{segment_id}/mock-setup")
def scheduled_mock_setup(segment_id: str, reattempt: bool = False, current_user: dict = Depends(get_current_user)):
    with get_db_connection() as conn:
        _require_pg(conn)
        result = start_run(conn,current_user["user_id"],segment_id,reattempt,preview=True)
        conn.rollback()
        return result


@router.post("/segments/{segment_id}/start-mock")
def start_scheduled_mock(segment_id: str, reattempt: bool = Query(False), current_user: dict = Depends(get_current_user), x_mock_device: str = Header(default="")):
    with get_db_connection() as conn:
        _require_pg(conn)
        result = start_run(conn,current_user["user_id"],segment_id,reattempt)
        claim_device(conn,{"run_status":result["companion"]["status"],"run_id":result["companion"]["runId"]},x_mock_device)
        conn.commit()
        return result


class MockDraftRequest(BaseModel):
    release: bool = False
    answers: list[AttemptAnswerIn] = Field(default_factory=list,max_length=400)
    current_index: int = Field(0,ge=0)


@router.patch("/runs/{run_id}/draft")
def patch_mock_draft(run_id: str, payload: MockDraftRequest, current_user: dict = Depends(get_current_user), x_mock_device: str = Header(default="")):
    with get_db_connection() as conn:
        _require_pg(conn)
        from database.companion_mock import get_run
        active = get_run(conn,current_user["user_id"],run_id=run_id,lock=True)
        claim_device(conn,active,x_mock_device,release=payload.release)
        result = save_draft(conn,current_user["user_id"],run_id,[a.model_dump() for a in payload.answers],payload.current_index)
        conn.commit()
        return result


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
        if membership["role"] not in ("owner", "admin", "editor"):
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
        if membership["role"] not in ("owner", "admin", "editor"):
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
        if not membership or membership["role"] not in ("owner", "admin", "editor"):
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
        if not membership or membership["role"] not in ("owner", "admin", "editor"):
            conn.rollback()
            raise HTTPException(status_code=403, detail="You do not have permission to delete this task.")
        conn.commit()
    return {"success": True}

# ===== User-scoped Companion v16 data =====

def _require_pg(conn):
    if not is_postgres(conn):
        raise HTTPException(status_code=501, detail="This Companion feature requires the PostgreSQL schema migration.")


def _membership(conn, plan_id, uid, edit=False):
    member=get_plan_membership(conn,plan_id,uid)
    if not member:
        raise HTTPException(status_code=404,detail="Study plan not found.")
    if edit and member["role"] not in ("owner","admin","editor"):
        raise HTTPException(status_code=403,detail="This plan is read-only.")
    return member


def _window(start_date,end_date):
    if end_date < start_date or (end_date-start_date).days>366:
        raise HTTPException(status_code=400,detail="Choose a valid period of at most 367 days.")


class SegmentProgressRequest(BaseModel):
    state: Optional[Literal["scheduled","in_progress","partial","completed","skipped","rescheduled"]] = None
    completion_percent: Optional[int] = Field(None,ge=0,le=100)
    recorded_seconds: Optional[int] = Field(None,ge=0,le=604800)
    personal_notes: Optional[str] = Field(None,max_length=5000)
    remarks: Optional[str] = Field(None,max_length=2000)
    subject_label: Optional[str] = Field(None,max_length=64)
    activity_type: Optional[Literal["Study","Revision","Breaks","Custom activities"]] = None


class MemberPreferencesRequest(BaseModel):
    pinned: Optional[bool] = None
    show_in_global: Optional[bool] = None


class CalendarPreferencesRequest(BaseModel):
    # Settings are shared only for the authenticated user; strict JSON-size caps.
    calendar_settings: Optional[dict[str, Any]] = None
    calendar_filters: Optional[dict[str, Any]] = None


class LockRequest(BaseModel):
    locked: bool


@router.patch("/segments/{segment_id}/progress")
def patch_segment_progress(segment_id: str,payload: SegmentProgressRequest,current_user: dict=Depends(get_current_user)):
    uid=current_user["user_id"]
    with get_db_connection() as conn:
        _require_pg(conn)
        segment=get_segment_with_plan(conn,segment_id)
        if not segment:raise HTTPException(status_code=404,detail="Activity not found.")
        _membership(conn,segment["plan_id"],uid)
        if payload.state=="rescheduled":
            raise HTTPException(status_code=400,detail="Use the reschedule action and choose a new time.")
        changes=payload.model_dump(exclude_none=True)
        try:
            track=update_segment_progress(conn,segment,uid,changes)
            conn.commit()
        except CompanionConflict as exc:
            conn.rollback()
            raise HTTPException(status_code=409,detail=str(exc)) from exc
    return {"track":track}


@router.get("/preferences")
def preferences(current_user: dict=Depends(get_current_user)):
    with get_db_connection() as conn:
        _require_pg(conn)
        return get_companion_preferences(conn,current_user["user_id"])


@router.patch("/preferences")
def patch_preferences(payload: CalendarPreferencesRequest,current_user: dict=Depends(get_current_user)):
    import json
    data=payload.model_dump(exclude_none=True)
    if len(json.dumps(data))>16000:
        raise HTTPException(status_code=400,detail="Calendar preferences are too large.")
    settings=payload.calendar_settings or {}
    # Keep only known visible options; do not let arbitrary keys become application settings.
    keys={"creation_locked","snap","move","resize","delete","duplicate","paste","status","series","discard","bulk","conflict","density",
          "busy","first","start","end","format","duration_study","duration_mock","duration_break","duration_analysis","view"}
    if any(k not in keys for k in settings):
        raise HTTPException(status_code=400,detail="Unknown calendar preference.")
    if "creation_locked" in settings and type(settings["creation_locked"]) is not bool:
        raise HTTPException(status_code=400,detail="Invalid calendar lock.")
    bounds={"snap":(1,60),"density":(25,200),"first":(0,6),"start":(0,23),"end":(1,24),"duration_study":(1,1440),
            "duration_mock":(1,1440),"duration_break":(1,1440),"duration_analysis":(1,1440)}
    for key,(lo,hi) in bounds.items():
        if key in settings and (type(settings[key]) is not int or not lo<=settings[key]<=hi):
            raise HTTPException(status_code=400,detail=f"Invalid {key}.")
    with get_db_connection() as conn:
        _require_pg(conn)
        existing=get_companion_preferences(conn,current_user["user_id"])
        merged={**(existing["calendar_settings"] or {}),**settings}
        if merged.get("start",0)>=merged.get("end",24):
            raise HTTPException(status_code=400,detail="Calendar end must be after start.")
        if "format" in settings and settings["format"] not in (12,24):
            raise HTTPException(status_code=400,detail="Time format must be 12 or 24.")
        result=save_companion_preferences(conn,current_user["user_id"],settings,payload.calendar_filters)
        conn.commit()
    return result


@router.patch("/plans/{plan_id}/preferences")
def patch_plan_preferences(plan_id: str,payload: MemberPreferencesRequest,current_user: dict=Depends(get_current_user)):
    uid=current_user["user_id"]
    with get_db_connection() as conn:
        _require_pg(conn)
        _membership(conn,plan_id,uid)
        result=save_member_preferences(conn,plan_id,uid,payload.pinned,payload.show_in_global)
        conn.commit()
    return result


@router.patch("/blocks/{block_id}/lock")
def lock_block(block_id: str,payload: LockRequest,current_user: dict=Depends(get_current_user)):
    uid=current_user["user_id"]
    with get_db_connection() as conn:
        _require_pg(conn)
        block=get_block_by_id(conn,block_id)
        if not block:raise HTTPException(status_code=404,detail="Study block not found.")
        _membership(conn,block["plan_id"],uid,edit=True)
        series_scope_blocks(conn,block_id,"one")
        before=snapshot_blocks(conn,[block_id])
        result=set_block_lock(conn,block_id,uid,payload.locked)
        if not result:raise HTTPException(status_code=404,detail="Study block not found.")
        result["change_id"]=record_schedule_change(conn,block["plan_id"],uid,"lock" if payload.locked else "unlock",before,snapshot_blocks(conn,[block_id]))
        conn.commit()
    return result


@router.patch("/segments/{segment_id}/lock")
def lock_segment(segment_id: str,payload: LockRequest,current_user: dict=Depends(get_current_user)):
    uid=current_user["user_id"]
    with get_db_connection() as conn:
        _require_pg(conn)
        segment=get_segment_with_plan(conn,segment_id)
        if not segment:raise HTTPException(status_code=404,detail="Activity not found.")
        _membership(conn,segment["plan_id"],uid,edit=True)
        try:
            series_scope_blocks(conn,segment["block_id"],"one")
            before=snapshot_blocks(conn,[segment["block_id"]])
            result=set_segment_lock(conn,segment_id,uid,payload.locked)
            result["change_id"]=record_schedule_change(conn,segment["plan_id"],uid,"lock" if payload.locked else "unlock",before,snapshot_blocks(conn,[segment["block_id"]]))
            conn.commit()
        except CompanionConflict as exc:
            conn.rollback()
            raise HTTPException(status_code=409,detail=str(exc)) from exc
    return result


@router.get("/global")
def global_calendar(start_date: date=Query(...),end_date: date=Query(...),current_user: dict=Depends(get_current_user), request: Request = None):
    _window(start_date,end_date)
    uid=current_user["user_id"]
    with get_db_connection() as conn:
        if is_postgres(conn): finalize_due_runs(conn,uid)
        _require_pg(conn)
        plans=get_user_plans(conn,uid)
        visible=[p for p in plans if p.get("show_in_global",True)]
        by_id = {p["plan_id"]: p for p in visible}
        blocks = calendar_read(request, conn, list(by_id), start_date.isoformat(), end_date.isoformat(), uid)
        for block in blocks:
            plan = by_id[block["plan_id"]]
            block.update(plan_title=plan["title"], my_role=plan["my_role"])
        blocks.sort(key=lambda b:(b["block_date"],b["start_minute"],b["block_id"]))
        return {"plans":plans,"visible_plan_ids":[p["plan_id"] for p in visible],"blocks":blocks,"summary":calendar_summary(blocks)}


@router.get("/dashboard")
def companion_dashboard(day: date=Query(...),current_user: dict=Depends(get_current_user), request: Request = None):
    uid=current_user["user_id"]
    with get_db_connection() as conn:
        if is_postgres(conn): finalize_due_runs(conn,uid)
        _require_pg(conn)
        plans=get_user_plans(conn,uid)
        preferences=get_companion_preferences(conn,uid)
        first=int((preferences.get("calendar_settings") or {}).get("first",0))
        dow=(day.weekday()+1)%7
        # My Plans always uses current week, not the sidebar's browsed date.
        today=_now_in_tz("Asia/Kolkata").date()
        cur_dow=(today.weekday()+1)%7
        week_start=today-timedelta(days=(cur_dow-first)%7)
        week_end=week_start+timedelta(days=6)
        by_id = {p["plan_id"]: p for p in plans}
        weeks = {pid: [] for pid in by_id}
        start, end, selected = week_start.isoformat(), week_end.isoformat(), day.isoformat()
        rows = calendar_read(request, conn, list(by_id), start, end, uid,
                                   extra_day=None if start <= selected <= end else selected)
        blocks = []
        for block in rows:
            pid = block["plan_id"]
            if start <= block["block_date"] <= end:
                weeks[pid].append(block)
            if block["block_date"] == selected:
                block.update(plan_title=by_id[pid]["title"], my_role=by_id[pid]["my_role"])
                blocks.append(block)
        for pid, plan in by_id.items():
            plan.update(week_summary=calendar_summary(weeks[pid]), week_start=start, week_end=end)
        blocks.sort(key=lambda b:(b["start_minute"],b["end_minute"],b["block_id"]))
        return {"plans":plans,"day":day.isoformat(),"blocks":blocks,"preferences":preferences}


@router.get("/analytics")
def companion_analytics(start_date: date=Query(...),end_date: date=Query(...),plan_id: Optional[str]=Query(None),current_user: dict=Depends(get_current_user)):
    _window(start_date,end_date)
    uid=current_user["user_id"]
    with get_db_connection() as conn:
        if is_postgres(conn): finalize_due_runs(conn,uid)
        _require_pg(conn)
        plans=get_user_plans(conn,uid)
        if plan_id and not any(p["plan_id"]==plan_id for p in plans):
            raise HTTPException(status_code=404,detail="Study plan not found.")
        selected=[p for p in plans if (p["plan_id"]==plan_id if plan_id else p.get("show_in_global",True))]
        ids = [p["plan_id"] for p in selected]
        rows = get_calendar_blocks(conn, ids, start_date.isoformat(), end_date.isoformat(), uid, summary_only=True)
        groups = {pid: [] for pid in ids}
        for row in rows:
            groups[row["plan_id"]].append(row)
        blocks = [row for group in groups.values() for row in group]
        return {"summary":calendar_summary(blocks),"plan_ids":[p["plan_id"] for p in selected],"start_date":start_date.isoformat(),"end_date":end_date.isoformat()}

class BacklogRequest(BaseModel):
    title: Optional[str]=Field(None,min_length=1,max_length=255)
    mode: Optional[Literal["study","mock","break","analysis","custom"]]=None
    duration_minutes: Optional[int]=Field(None,ge=1,le=1440)
    source_segment_id: Optional[str]=Field(None,max_length=36)
    notes: Optional[str]=Field(None,max_length=5000)


class ScheduleBacklogRequest(BaseModel):
    block_date: date
    start_minute: int=Field(...,ge=0,lt=1440)
    allow_overlap: bool=False


@router.get("/plans/{plan_id}/backlog")
def list_backlog(plan_id: str,current_user: dict=Depends(get_current_user)):
    uid=current_user["user_id"]
    with get_db_connection() as conn:
        _require_pg(conn);_membership(conn,plan_id,uid)
        return {"items":get_backlog(conn,plan_id,uid)}


@router.post("/plans/{plan_id}/backlog")
def add_backlog(plan_id: str,payload: BacklogRequest,current_user: dict=Depends(get_current_user)):
    uid=current_user["user_id"]
    with get_db_connection() as conn:
        _require_pg(conn);_membership(conn,plan_id,uid,edit=True)
        source=get_segment_with_plan(conn,payload.source_segment_id) if payload.source_segment_id else None
        if payload.source_segment_id and (not source or source["plan_id"]!=plan_id):
            raise HTTPException(status_code=404,detail="Activity not found in this plan.")
        if not source and not (payload.title and payload.mode and payload.duration_minutes):
            raise HTTPException(status_code=400,detail="Enter an activity title, type and duration.")
        try:
            if source:series_scope_blocks(conn,source["block_id"],"one")
            item=create_backlog(conn,plan_id,uid,payload.title,payload.mode,payload.duration_minutes,source,notes=payload.notes)
            conn.commit()
        except CompanionConflict as exc:
            conn.rollback();raise HTTPException(status_code=409,detail=str(exc)) from exc
        return {"item":item}


@router.post("/plans/{plan_id}/backlog/{backlog_id}/schedule")
def reschedule_backlog(plan_id: str,backlog_id: str,payload: ScheduleBacklogRequest,current_user: dict=Depends(get_current_user)):
    uid=current_user["user_id"]
    with get_db_connection() as conn:
        _require_pg(conn);member=_membership(conn,plan_id,uid,edit=True)
        if plan_time({"block_date":payload.block_date.isoformat(),"timezone":member["timezone"]},payload.start_minute)<=datetime.now(timezone.utc):
            raise HTTPException(status_code=400,detail="Choose a future time.")
        try:
            result=schedule_backlog(conn,plan_id,uid,backlog_id,payload.block_date.isoformat(),payload.start_minute,payload.allow_overlap)
            before={"blocks":[],"backlog":[{"backlog_id":backlog_id,"backlog_status":"pending","rescheduled_segment_id":None}]}
            after=snapshot_blocks(conn,[result["block_id"]])
            after["backlog"]=[{"backlog_id":backlog_id,"backlog_status":"rescheduled","rescheduled_segment_id":result["segment_id"]}]
            result["change_id"]=record_schedule_change(conn,plan_id,uid,"reschedule",before,after)
            conn.commit()
        except CompanionConflict as exc:
            conn.rollback();raise HTTPException(status_code=409,detail=str(exc)) from exc
        return result


@router.delete("/plans/{plan_id}/backlog/{backlog_id}")
def delete_backlog(plan_id: str,backlog_id: str,current_user: dict=Depends(get_current_user)):
    uid=current_user["user_id"]
    with get_db_connection() as conn:
        _require_pg(conn);_membership(conn,plan_id,uid,edit=True)
        if not dismiss_backlog(conn,plan_id,uid,backlog_id):raise HTTPException(status_code=404,detail="Pending backlog item not found.")
        conn.commit()
    return {"success":True}


@router.get("/plans/{plan_id}/history")
def list_history(plan_id: str,current_user: dict=Depends(get_current_user)):
    uid=current_user["user_id"]
    with get_db_connection() as conn:
        _require_pg(conn);_membership(conn,plan_id,uid)
        return {"changes":get_schedule_history(conn,plan_id,uid)}


@router.post("/plans/{plan_id}/history/{change_id}/{action}")
def undo_redo(plan_id: str,change_id: str,action: Literal["undo","redo"],current_user: dict=Depends(get_current_user)):
    uid=current_user["user_id"]
    with get_db_connection() as conn:
        _require_pg(conn);_membership(conn,plan_id,uid,edit=True)
        try:
            result=reverse_schedule_change(conn,plan_id,uid,change_id,action)
            conn.commit()
        except CompanionConflict as exc:
            conn.rollback();raise HTTPException(status_code=409,detail=str(exc)) from exc
        return result


class TemplateRow(BaseModel):
    source_segment_id: Optional[str] = Field(None,max_length=36)
    source_template_row_uid: Optional[str] = Field(None,max_length=80)
    uid: str = Field(...,min_length=1,max_length=80)
    mode: Literal["study","mock","break","analysis","custom"]
    title: str = Field(...,min_length=1,max_length=255)
    len: int = Field(...,ge=1,le=1440)
    notes: Optional[str] = Field(None,max_length=5000)
    mock_test_id: Optional[str] = None
    question_config: Optional[dict[str,Any]] = None
    subject_id: Optional[int] = Field(None,ge=1)
    activity_type: Optional[str] = Field(None,max_length=32)
    linked_uid: Optional[str] = Field(None,max_length=80)
    auto_link: bool = True

class TemplateRequest(BaseModel):
    source_template_id: Optional[str] = Field(None,max_length=36)
    title: str = Field(...,min_length=1,max_length=255)
    color: Literal["green","blue","purple","amber","rose","yellow"] = "green"
    notes: Optional[str] = Field(None,max_length=5000)
    rows: list[TemplateRow] = Field(...,min_length=1,max_length=20)

@router.get("/plans/{plan_id}/templates")
def templates_list(plan_id:str,current_user:dict=Depends(get_current_user)):
    uid=current_user["user_id"]
    with get_db_connection() as conn:
        _require_pg(conn);_membership(conn,plan_id,uid)
        return {"templates":list_templates(conn,plan_id,uid)}

@router.post("/plans/{plan_id}/templates")
def templates_create(plan_id:str,payload:TemplateRequest,current_user:dict=Depends(get_current_user)):
    uid=current_user["user_id"]
    with get_db_connection() as conn:
        _require_pg(conn);_membership(conn,plan_id,uid,edit=True)
        template=save_template(conn,plan_id,uid,payload.model_dump());conn.commit()
        return {"template":template}

@router.put("/plans/{plan_id}/templates/{template_id}")
def templates_update(plan_id:str,template_id:str,payload:TemplateRequest,current_user:dict=Depends(get_current_user)):
    uid=current_user["user_id"]
    with get_db_connection() as conn:
        _require_pg(conn);_membership(conn,plan_id,uid,edit=True)
        template=save_template(conn,plan_id,uid,payload.model_dump(),template_id);conn.commit()
        return {"template":template}

@router.delete("/plans/{plan_id}/templates/{template_id}")
def templates_delete(plan_id:str,template_id:str,current_user:dict=Depends(get_current_user)):
    uid=current_user["user_id"]
    with get_db_connection() as conn:
        _require_pg(conn);_membership(conn,plan_id,uid,edit=True)
        delete_template(conn,plan_id,uid,template_id);conn.commit()
        return {"success":True}

class BlockCopyDestination(BaseModel):
    block_date: date
    start_minute: int = Field(...,ge=0,lt=1440)

class BlockCopyRequest(BaseModel):
    destinations: list[BlockCopyDestination] = Field(...,min_length=1,max_length=366)
    segment_id: Optional[str] = Field(None,max_length=36)
    allow_overlap: bool = False

class BlockRepeatRequest(BaseModel):
    recurrence: dict[str,Any]
    expected_version: Optional[int] = Field(None,ge=1)
    allow_overlap: bool=False

@router.post('/blocks/{block_id}/copy')
def copy_block(block_id:str,payload:BlockCopyRequest,current_user:dict=Depends(get_current_user)):
    from database.companion import copy_study_block
    uid=current_user['user_id']
    with get_db_connection() as conn:
        _require_pg(conn);existing=get_block_by_id(conn,block_id)
        if not existing:raise HTTPException(status_code=404,detail='Study block not found.')
        _membership(conn,existing['plan_id'],uid,edit=True)
        try:
            result=copy_study_block(conn,block_id,uid,[x.model_dump(mode='json') for x in payload.destinations],payload.segment_id,payload.allow_overlap);conn.commit();return result
        except (CompanionConflict,ValueError) as e:
            conn.rollback();raise HTTPException(status_code=409,detail=str(e)) from e

@router.post('/blocks/{block_id}/repeat')
def repeat_block(block_id:str,payload:BlockRepeatRequest,current_user:dict=Depends(get_current_user)):
    from database.companion import repeat_existing_block
    uid=current_user['user_id']
    with get_db_connection() as conn:
        _require_pg(conn);existing=get_block_by_id(conn,block_id)
        if not existing:raise HTTPException(status_code=404,detail='Study block not found.')
        _membership(conn,existing['plan_id'],uid,edit=True)
        try:
            result=repeat_existing_block(conn,block_id,uid,payload.recurrence,payload.expected_version,payload.allow_overlap);conn.commit();return result
        except (CompanionConflict,ValueError,OverflowError,KeyError) as e:
            conn.rollback();raise HTTPException(status_code=409 if isinstance(e,CompanionConflict) else 400,detail=str(e)) from e


@router.post('/segments/{segment_id}/reschedule')
def reschedule_activity(segment_id:str,payload:ScheduleBacklogRequest,current_user:dict=Depends(get_current_user)):
    uid=current_user['user_id']
    with get_db_connection() as conn:
        _require_pg(conn);source=get_segment_with_plan(conn,segment_id)
        if not source:raise HTTPException(status_code=404,detail='Activity not found.')
        member=_membership(conn,source['plan_id'],uid,edit=True)
        if plan_time({'block_date':payload.block_date.isoformat(),'timezone':member['timezone']},payload.start_minute)<=datetime.now(timezone.utc):
            raise HTTPException(status_code=400,detail='Choose a future time.')
        try:
            series_scope_blocks(conn,source['block_id'],'one')
            item=create_backlog(conn,source['plan_id'],uid,source=source)
            result=schedule_backlog(conn,source['plan_id'],uid,item['backlog_id'],payload.block_date.isoformat(),payload.start_minute,payload.allow_overlap)
            before={'blocks':[],'backlog':[{'backlog_id':item['backlog_id'],'backlog_status':'pending','rescheduled_segment_id':None}]}
            after=snapshot_blocks(conn,[result['block_id']]);after['backlog']=[{'backlog_id':item['backlog_id'],'backlog_status':'rescheduled','rescheduled_segment_id':result['segment_id']}]
            result['change_id']=record_schedule_change(conn,source['plan_id'],uid,'reschedule',before,after)
            conn.commit();return result
        except CompanionConflict as e:
            conn.rollback();raise HTTPException(status_code=409,detail=str(e)) from e

class BulkBlockRequest(BaseModel):
    action: Literal['move','copy','delete']
    block_ids: list[str] = Field(...,min_length=1,max_length=100)
    expected_versions: dict[str,int]
    destination_date: Optional[date] = None
    start_minute: Optional[int] = Field(None,ge=0,lt=1440)
    allow_overlap: bool=False

@router.post('/plans/{plan_id}/bulk')
def bulk_blocks(plan_id:str,payload:BulkBlockRequest,current_user:dict=Depends(get_current_user)):
    from database.companion import bulk_schedule_blocks
    uid=current_user['user_id']
    with get_db_connection() as conn:
        _require_pg(conn);_membership(conn,plan_id,uid,edit=True)
        try:
            result=bulk_schedule_blocks(conn,plan_id,uid,payload.action,payload.block_ids,payload.expected_versions,payload.destination_date.isoformat() if payload.destination_date else None,payload.start_minute,payload.allow_overlap);conn.commit();return result
        except (CompanionConflict,ValueError,OverflowError) as e:
            conn.rollback();raise HTTPException(status_code=409,detail=str(e)) from e


@router.get('/plans/{plan_id}/matching-questions')
def matching_questions(plan_id:str,subject_id:Optional[int]=None,sub_subject_id:Optional[int]=None,topic_id:Optional[int]=None,sub_topic_id:Optional[int]=None,difficulty:Optional[str]=None,rating:Optional[str]=None,history:Optional[str]=None,source:Optional[str]=None,asked_in:Optional[str]=None,current_user:dict=Depends(get_current_user)):
    from database.question_bank import get_random_questions
    uid=current_user['user_id']
    with get_db_connection() as conn:
        _require_pg(conn);_membership(conn,plan_id,uid,edit=True)
        total=get_random_questions(conn,subject_id=subject_id,sub_subject_id=sub_subject_id,topic_id=topic_id,sub_topic_id=sub_topic_id,difficulty=difficulty,rating=rating,history=history,source=source,asked_in=asked_in,user_id=uid,allow_all=True,count_only=True)
        return {'matching_count':total}

class MockPreviewRequest(BaseModel):
    segment_id: Optional[str]=Field(None,max_length=36)
    template_id: Optional[str]=Field(None,max_length=36)
    template_row_uid: Optional[str]=Field(None,max_length=80)
    mock_test_id: Optional[str]=None
    question_config: dict[str,Any]=Field(default_factory=dict)

@router.post('/plans/{plan_id}/mock-preview')
def preview_mock_config(plan_id:str,payload:MockPreviewRequest,current_user:dict=Depends(get_current_user)):
    from database.companion_mock import compose
    import json
    uid=current_user['user_id']
    with get_db_connection() as conn:
        _require_pg(conn);_membership(conn,plan_id,uid,edit=True)
        previous=get_segment_with_plan(conn,payload.segment_id) if payload.segment_id else None
        if payload.segment_id and (not previous or str(previous['plan_id']).strip()!=plan_id):raise HTTPException(status_code=404,detail='Activity not found in this plan.')
        if not previous and payload.template_id and payload.template_row_uid:
            template=get_template(conn,plan_id,uid,payload.template_id)
            previous=next((x for x in template['rows'] if x['uid']==payload.template_row_uid),None)
        try:
            cfg=authorize_config(conn,uid,payload.mock_test_id,payload.question_config,previous)
            selected=compose(conn,uid,{**(previous or {}),'block_id':(previous or {}).get('block_id'),'block_date':(previous or {}).get('block_date',date.today().isoformat()),'question_config':cfg,'mock_test_id':payload.mock_test_id})
            ids=[x[0] for x in selected];c=conn.cursor(dictionary=True)
            try:
                c.execute('SELECT question_id,question,content_json,option_a,option_b,option_c,option_d,options_json FROM questions WHERE question_id IN ('+','.join(['%s']*len(ids))+')',tuple(ids))
                byid={x['question_id']:x for x in c.fetchall()};result=[]
                for qid,label in selected:
                    q=byid.get(qid,{})
                    content=q.get('content_json');content=json.loads(content) if isinstance(content,str) else content
                    opts=q.get('options_json');opts=json.loads(opts) if isinstance(opts,str) else opts
                    result.append({'question_id':qid,'batch':label,'text':q.get('question') or (content.get('text','') if isinstance(content,dict) else ''),'options':[str(x.get('text','')) for x in opts if isinstance(x,dict)] if isinstance(opts,list) else [q.get('option_'+k) or '' for k in 'abcde' if q.get('option_'+k)]})
                return {'questions':result,'total':len(result)}
            finally:c.close()
        finally:
            # A preview may validate a pasted batch in a transaction but must not persist it.
            conn.rollback()


class AgendaRequest(BaseModel):
    action: Literal["Completed","Skipped","Rescheduled"]
    segment_ids: list[str]=Field(min_length=1,max_length=100)
    versions: dict[str,int]
    block_date: Optional[date]=None
    start_minute: Optional[int]=Field(None,ge=0,lt=1440)
    allow_overlap: bool=False


@router.post("/plans/{plan_id}/agenda")
def apply_agenda(plan_id:str,payload:AgendaRequest,current_user:dict=Depends(get_current_user)):
    from database.companion import move_agenda_segments
    uid=current_user["user_id"]
    moving=payload.action=="Rescheduled"
    with get_db_connection() as conn:
        _require_pg(conn)
        member=_membership(conn,plan_id,uid,edit=moving)
        sources=[get_segment_with_plan(conn,sid) for sid in sorted(set(payload.segment_ids))]
        if any(not s or s["plan_id"]!=plan_id for s in sources):
            raise HTTPException(status_code=404,detail="Activity not found.")
        try:
            if moving:
                if payload.block_date is None or payload.start_minute is None or plan_time(
                    {"block_date":payload.block_date.isoformat(),"timezone":member["timezone"]},
                    payload.start_minute)<=datetime.now(timezone.utc):
                    raise HTTPException(status_code=400,detail="Choose a future start time.")
                result=move_agenda_segments(conn,plan_id,uid,sources,payload.versions,
                    payload.block_date.isoformat(),payload.start_minute,payload.allow_overlap)
            else:
                for source in sources:
                    update_segment_progress(conn,source,uid,{"state":payload.action.lower()})
                result={"updated":len(sources)}
            conn.commit()
            return result
        except CompanionConflict as exc:
            conn.rollback()
            raise HTTPException(status_code=409,detail=str(exc)) from exc
