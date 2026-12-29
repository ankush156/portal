"""
Authentication helpers: Supabase Auth token verification + signed HttpOnly
session cookie management.
"""

import functools
import hashlib
import json
import os
import urllib.error
import urllib.request
from typing import Optional

from fastapi import HTTPException, Request, status
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer

from database.database import is_postgres, get_db_connection
from database.portal_sessions import active, REPLACED

COOKIE_NAME = "portal_session"
SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30  # 30 days


@functools.lru_cache(maxsize=1)
def _get_serializer() -> URLSafeTimedSerializer:
    raw_secret = (
        os.getenv("SESSION_SECRET", "").strip()
        or os.getenv("DATABASE_URL", "").strip()
        or "local-dev-portal-session-secret"
    )
    key = hashlib.sha256(raw_secret.encode("utf-8")).hexdigest()
    return URLSafeTimedSerializer(key, salt="portal-auth-session")


def create_session_token(user: dict, sid: str) -> str:
    payload = {
        "sid": sid,
        "user_id": int(user["user_id"]),
        "username": user.get("username") or user.get("name") or "user",
        "email": user.get("email") or "",
        "name": user.get("name") or user.get("username") or "User",
        "avatar_url": user.get("avatar_url") or "",
    }
    return _get_serializer().dumps(payload)


def decode_session_token(token: str) -> Optional[dict]:
    if not token:
        return None
    try:
        data = _get_serializer().loads(token, max_age=SESSION_MAX_AGE_SECONDS)
        if not isinstance(data, dict) or "user_id" not in data:
            return None
        return data
    except (BadSignature, SignatureExpired):
        return None


def get_optional_user(request: Request) -> Optional[dict]:
    token = request.cookies.get(COOKIE_NAME)
    user=decode_session_token(token)
    if not user:
        return None
    sid=user.pop("sid",None)
    legacy=not sid
    sid=sid or hashlib.sha256(token.encode()).hexdigest()
    with get_db_connection() as conn:
        if not active(conn,user["user_id"],sid,legacy):
            request.state.displaced=True
            return None
    request.state.portal_sid=sid
    return user


def get_current_user(request: Request) -> dict:
    user = get_optional_user(request)
    if not user:
        if getattr(request.state,'displaced',False):
            raise HTTPException(401,REPLACED,headers={"X-Portal-Replaced":"1"})
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please log in.",
        )
    return user


def get_supabase_config() -> dict:
    url = os.getenv("SUPABASE_URL", "https://gvlpyzbvkyuyvnxmtynl.supabase.co").strip().rstrip("/")
    anon_key = os.getenv("SUPABASE_ANON_KEY", "").strip()
    return {"supabaseUrl": url, "supabaseAnonKey": anon_key}


def verify_supabase_token(access_token: str) -> dict:
    """
    Verifies a Supabase access_token directly against Supabase Auth
    (/auth/v1/user) and returns the verified user profile dict.
    """
    cfg = get_supabase_config()
    if not cfg["supabaseUrl"] or not cfg["supabaseAnonKey"]:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="SUPABASE_URL and SUPABASE_ANON_KEY must be configured on the server.",
        )

    req = urllib.request.Request(
        f"{cfg['supabaseUrl']}/auth/v1/user",
        headers={
            "Authorization": f"Bearer {access_token}",
            "apikey": cfg["supabaseAnonKey"],
            "Accept": "application/json",
        },
        method="GET",
    )

    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid or expired Supabase session ({exc.code}).",
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Could not verify session with Supabase Auth: {exc}",
        ) from exc

    if not data or not data.get("id"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Supabase user payload.",
        )
    return data


def get_or_create_user_from_supabase(conn, supa_user: dict) -> dict:
    """
    Finds an existing portal user by supabase_uid or email, or creates a new one.
    If PRIMARY_USER_EMAIL matches the incoming email and user_id=1 has not been
    claimed yet, claims user_id=1 so all existing historical data is preserved.
    """
    supa_uid = supa_user["id"]
    email = (supa_user.get("email") or "").strip().lower()
    meta = supa_user.get("user_metadata") or {}
    requested_username = (meta.get("username") or "").strip().lower()[:100]
    full_name = (
        meta.get("full_name")
        or meta.get("name")
        or requested_username
        or (email.split("@")[0] if email else "User")
    ).strip()[:255]
    avatar_url = (meta.get("avatar_url") or meta.get("picture") or "").strip() or None

    cursor = conn.cursor(dictionary=True)
    try:
        # 1. Exact match by supabase_uid
        cursor.execute(
            "SELECT user_id, username, name, email, avatar_url FROM users WHERE supabase_uid = %s",
            (supa_uid,),
        )
        row = cursor.fetchone()
        if row:
            if avatar_url and row.get("avatar_url") != avatar_url:
                cursor.execute(
                    "UPDATE users SET avatar_url = %s WHERE user_id = %s",
                    (avatar_url, row["user_id"]),
                )
                row["avatar_url"] = avatar_url
            return row

        # 2. Match by email (e.g. if user_id=1 was pre-linked or user switched login method)
        if email:
            cursor.execute(
                "SELECT user_id, username, name, email, avatar_url FROM users WHERE LOWER(email) = %s",
                (email,),
            )
            row = cursor.fetchone()
            if row:
                new_uname = row["username"]
                if requested_username and requested_username != row["username"]:
                    cursor.execute(
                        "SELECT 1 FROM users WHERE LOWER(username) = %s AND user_id != %s",
                        (requested_username, row["user_id"]),
                    )
                    if not cursor.fetchone():
                        new_uname = requested_username
                new_name = full_name or row["name"]
                cursor.execute(
                    "UPDATE users SET supabase_uid = %s, username = %s, name = %s, avatar_url = COALESCE(%s, avatar_url) WHERE user_id = %s",
                    (supa_uid, new_uname, new_name, avatar_url, row["user_id"]),
                )
                row["username"] = new_uname
                row["name"] = new_name
                row["avatar_url"] = avatar_url or row.get("avatar_url")
                return row

        # 3. Auto-claim user_id=1 if PRIMARY_USER_EMAIL is configured and matches
        primary_email = os.getenv("PRIMARY_USER_EMAIL", "").strip().lower()
        if primary_email and email == primary_email:
            cursor.execute(
                "SELECT user_id, username, name, email, supabase_uid FROM users WHERE user_id = 1"
            )
            u1 = cursor.fetchone()
            if u1 and not u1.get("supabase_uid"):
                new_username = (requested_username or email)[:100]
                cursor.execute(
                    """
                    UPDATE users
                    SET username = %s, name = %s, email = %s, supabase_uid = %s, avatar_url = %s
                    WHERE user_id = 1
                    """,
                    (new_username, full_name, email, supa_uid, avatar_url),
                )
                return {
                    "user_id": 1,
                    "username": new_username,
                    "name": full_name,
                    "email": email,
                    "avatar_url": avatar_url,
                }

        # 4. Otherwise create a brand new user row (user_id >= 2)
        base_username = (requested_username or (email.split("@")[0] if email else "") or supa_uid)[:90]
        username = base_username
        cursor.execute("SELECT 1 FROM users WHERE LOWER(username) = LOWER(%s)", (username,))
        if cursor.fetchone():
            username = f"{base_username[:80]}_{supa_uid[:6]}"

        if is_postgres(conn):
            cursor.execute(
                """
                INSERT INTO users (username, name, email, supabase_uid, avatar_url)
                VALUES (%s, %s, %s, %s, %s)
                RETURNING user_id, username, name, email, avatar_url
                """,
                (username, full_name, email or None, supa_uid, avatar_url),
            )
            return cursor.fetchone()

        cursor.execute(
            """
            INSERT INTO users (username, name, email, supabase_uid, avatar_url)
            VALUES (%s, %s, %s, %s, %s)
            """,
            (username, full_name, email or None, supa_uid, avatar_url),
        )
        new_id = cursor.lastrowid
        return {
            "user_id": new_id,
            "username": username,
            "name": full_name,
            "email": email or None,
            "avatar_url": avatar_url,
        }
    finally:
        cursor.close()
