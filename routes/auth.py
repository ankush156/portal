"""
Authentication routes:
  GET  /api/auth/config   -> public Supabase URL & anon key for frontend client
  POST /api/auth/session  -> verifies Supabase JWT & sets HttpOnly session cookie
  GET  /api/auth/me       -> returns current logged-in user info
  POST /api/auth/logout   -> clears session cookie
"""

import re
from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel

from auth import (
    COOKIE_NAME,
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


@router.get("/config")
def auth_config():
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


@router.post("/session")
def create_session(payload: SessionExchangeRequest, response: Response):
    supa_user = verify_supabase_token(payload.access_token)

    with get_db_connection() as conn:
        user = get_or_create_user_from_supabase(conn, supa_user)
        conn.commit()

    session_token = create_session_token(user)
    response.set_cookie(
        key=COOKIE_NAME,
        value=session_token,
        max_age=SESSION_MAX_AGE_SECONDS,
        httponly=True,
        samesite="lax",
        path="/",
    )

    return {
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
    return {"user": current_user}


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie(key=COOKIE_NAME, path="/")
    return {"success": True}
