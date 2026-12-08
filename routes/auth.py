"""
Authentication routes:
  GET  /api/auth/config   -> public Supabase URL & anon key for frontend client
  POST /api/auth/session  -> verifies Supabase JWT & sets HttpOnly session cookie
  GET  /api/auth/me       -> returns current logged-in user info
  POST /api/auth/logout   -> clears session cookie
"""

from fastapi import APIRouter, Depends, Response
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
