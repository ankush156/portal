"""
Authentication routes:
  GET  /api/auth/config   -> public Supabase URL & anon key for frontend client
  POST /api/auth/session  -> verifies Supabase JWT & sets HttpOnly session cookie
  GET  /api/auth/me       -> returns current logged-in user info
  POST /api/auth/logout   -> clears session cookie
"""

import re
import json
import os
from psycopg2.errors import UniqueViolation
from fastapi import Request
from database.portal_sessions import activate
from database.database import is_postgres
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel

from auth import (
    COOKIE_NAME,
    portal_role,
    SESSION_MAX_AGE_SECONDS,
    create_session_token,
    get_current_user,
    get_or_create_user_from_supabase,
    get_supabase_config,
    verify_supabase_token,
)
from database.database import get_db_connection

router = APIRouter(prefix="/api/auth", tags=["auth"])


class SessionExchangeRequest(BaseModel):
    access_token: str
    username: Optional[str] = None


class UpdateProfileRequest(BaseModel):
    full_name: str
    username: str
    phone: Optional[str] = None


@router.get("/config")
def auth_config(response: Response):
    response.headers["Cache-Control"] = "no-store"
    return get_supabase_config()


@router.get("/check-username")
def check_username(username: str = Query(..., min_length=3, max_length=30)):
    cleaned = username.strip().lower()
    if not re.fullmatch(r"[a-z0-9_.-]{3,30}", cleaned):
        return {
            "available": False,
            "reason": "Username must be 3-30 characters (letters, numbers, _, ., -).",
        }
    with get_db_connection() as conn:
        cur = conn.cursor()
        cur.execute("SELECT 1 FROM users WHERE LOWER(username) = %s", (cleaned,))
        exists = cur.fetchone() is not None
        cur.close()
    if exists:
        return {"available": False, "reason": "This username is already taken."}
    return {"available": True}


def set_session_cookie(response, request, token):
    response.set_cookie(
        key=COOKIE_NAME, value=token, max_age=SESSION_MAX_AGE_SECONDS,
        httponly=True, samesite="lax", path="/",
        secure=request.url.scheme == "https" or bool(os.getenv("RENDER")) or os.getenv("COOKIE_SECURE") == "1",
    )


@router.post("/session")
def create_session(payload: SessionExchangeRequest, response: Response, request: Request):
    supa_user = verify_supabase_token(payload.access_token)

    try:
        with get_db_connection() as conn:
            user = get_or_create_user_from_supabase(conn, supa_user, (payload.username or "").strip().lower())
            sid, resume = activate(conn, user["user_id"], supa_user["id"], payload.access_token)
            conn.commit()
    except UniqueViolation as exc:
        if "username" in (exc.diag.constraint_name or ""):
            raise HTTPException(409, "Choose a different username.") from exc
        raise HTTPException(409, "Account details conflict. Retry sign-in or contact support.") from exc
    set_session_cookie(response, request, create_session_token(user, sid))
    return {
        "resume": resume,
        "user": {
            "user_id": user["user_id"],
            "username": user.get("username") or user["name"],
            "name": user["name"],
            "email": user.get("email"),
            "avatar_url": user.get("avatar_url"),
        }
    }


@router.get("/me")
def get_me(current_user: dict = Depends(get_current_user)):
    with get_db_connection() as conn:
        cur = conn.cursor(dictionary=True)
        cur.execute(
            "SELECT user_id, username, name, email, phone, avatar_url, supabase_uid FROM users WHERE user_id = %s",
            (current_user["user_id"],),
        )
        row = cur.fetchone()
        cur.close()
    if not row:
        raise HTTPException(401, "Account no longer available.")
    return {"user": {**row, "role": portal_role(row)}}


@router.put("/profile")
def update_profile(
    request: Request,
    payload: UpdateProfileRequest,
    response: Response,
    current_user: dict = Depends(get_current_user),
):
    uid = current_user["user_id"]
    full_name = payload.full_name.strip()[:255]
    username = payload.username.strip().lower()
    phone = (payload.phone or "").strip()[:30] or None

    if not full_name:
        raise HTTPException(status_code=400, detail="Full name cannot be empty.")
    if not re.fullmatch(r"[a-z0-9_.-]{3,30}", username):
        raise HTTPException(
            status_code=400,
            detail="Username must be 3-30 characters (letters, numbers, _, ., -).",
        )

    with get_db_connection() as conn:
        cur = conn.cursor(dictionary=True)
        cur.execute(
            "SELECT 1 FROM users WHERE LOWER(username) = %s AND user_id != %s",
            (username, uid),
        )
        if cur.fetchone():
            cur.close()
            raise HTTPException(status_code=409, detail="This username is already taken.")

        cur.execute(
            """
            UPDATE users
            SET name = %s, username = %s, phone = %s
            WHERE user_id = %s
            """,
            (full_name, username, phone, uid),
        )
        cur.execute(
            "SELECT user_id, username, name, email, phone, avatar_url, supabase_uid FROM users WHERE user_id = %s",
            (uid,),
        )
        updated = cur.fetchone()
        cur.close()
        conn.commit()

    session_token = create_session_token(updated,request.state.portal_sid)
    set_session_cookie(response, request, session_token)
    return {"user": {**updated, "role": portal_role(updated)}}


@router.post("/logout")
def logout(response: Response, request: Request):
    from auth import get_optional_user
    user=get_optional_user(request)
    if user:
        with get_db_connection() as conn:
            if is_postgres(conn):
                cur=conn.cursor()
                cur.execute("UPDATE portal_active_login SET revoked=true WHERE user_id=%s AND sid=%s",
                            (user["user_id"],request.state.portal_sid))
                conn.commit()
    response.delete_cookie(key=COOKIE_NAME, path="/")
    return {"success": True}

@router.get("/active")
def check_login(current_user: dict = Depends(get_current_user)):
    return {"ok": True, "user_id": current_user["user_id"]}


@router.get("/checkpoint")
@router.put("/checkpoint")
@router.delete("/checkpoint")
def checkpoint(request: Request, payload: Optional[dict] = None, current_user: dict = Depends(get_current_user)):
    with get_db_connection() as conn:
        if not is_postgres(conn):
            return {}
        cur=conn.cursor(dictionary=True)
        uid=current_user['user_id']
        args=(uid,request.state.portal_sid)
        if request.method=="GET":
            cur.execute("""SELECT checkpoint,extract(epoch from now()-saved_at) AS elapsed
                FROM portal_active_login WHERE user_id=%s AND sid=%s AND NOT revoked
                AND saved_at>now()-interval '24 hours'""",args)
            return cur.fetchone() or {}
        path=(payload or {}).get("path","")
        if not re.fullmatch(r"/(?:tests|practice/session)/[\w-]+(?:\?[^#\s\\]*)?",path):
            raise HTTPException(400,"Invalid exam path")
        if request.method=="DELETE":
            cur.execute("""UPDATE portal_active_login SET checkpoint=NULL,saved_at=NULL
                WHERE user_id=%s AND sid=%s AND checkpoint->>'path'=%s""",(*args,path))
        else:
            data=json.dumps(payload,ensure_ascii=False)
            if len(data.encode("utf8"))>8000000:
                raise HTTPException(413,"Draft too large")
            cur.execute("""UPDATE portal_active_login SET checkpoint=%s::jsonb,saved_at=now()
                WHERE user_id=%s AND sid=%s AND NOT revoked""",(data,*args))
            if cur.rowcount != 1:
                raise HTTPException(409, "Session changed. Reload to continue.")
        conn.commit()
        return {"ok": True, "user_id": current_user["user_id"]}
