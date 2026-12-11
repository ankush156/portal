"""
Dashboard routes for Home page stats, heatmap, badges, and recent exams.
"""

from typing import Optional
from fastapi import APIRouter, Depends, Query

from auth import get_current_user
from database.dashboard import get_dashboard_insights, get_dashboard_stats, get_recent_exams
from database.database import get_db_connection
from database.ttl_cache import get_or_set

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])

_DASHBOARD_TTL_SECONDS = 180


@router.get("/stats")
def dashboard_stats(
    year: Optional[int] = Query(default=None),
    current_user: dict = Depends(get_current_user),
):
    uid = current_user["user_id"]
    key = f"dash:{uid}:stats:{year or 'cur'}"

    def _load():
        with get_db_connection() as conn:
            return get_dashboard_stats(conn, user_id=uid, year=year)

    return get_or_set(key, _DASHBOARD_TTL_SECONDS, _load)


@router.get("/insights")
def dashboard_insights(
    subject: Optional[str] = Query(default=None),
    current_user: dict = Depends(get_current_user),
):
    uid = current_user["user_id"]
    key = f"dash:{uid}:insights:{subject or 'Overall'}"

    def _load():
        with get_db_connection() as conn:
            return get_dashboard_insights(conn, user_id=uid, subject=subject)

    return get_or_set(key, _DASHBOARD_TTL_SECONDS, _load)


@router.get("/recent-exams")
def dashboard_recent_exams(
    limit: int = Query(default=5, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
    date: Optional[str] = Query(default=None),
    current_user: dict = Depends(get_current_user),
):
    uid = current_user["user_id"]
    key = f"dash:{uid}:recent:{limit}:{offset}:{date or ''}"

    def _load():
        with get_db_connection() as conn:
            return get_recent_exams(
                conn,
                user_id=uid,
                limit=limit,
                offset=offset,
                date_str=date,
            )

    return get_or_set(key, _DASHBOARD_TTL_SECONDS, _load)
