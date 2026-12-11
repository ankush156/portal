"""
Bookmark routes.

POST /api/bookmarks/toggle — adds or removes a bookmark for a question.
    Returns the new bookmarked state so the frontend can update the
    button without a separate GET.

GET /api/bookmarks — returns all bookmarks for a user. Called on test
    page load to pre-populate the bookmark button state for each
    question in the current test.
"""

from fastapi import APIRouter, Depends, HTTPException

from auth import get_current_user
from database.database import get_db_connection
from database.ttl_cache import invalidate_user_dashboard
from database.bookmarks import (
    toggle_bookmark,
    get_bookmarks,
    get_bookmarked_questions,
    update_bookmark_meta,
)
from schemas.bookmarks import (
    BookmarkToggleRequest,
    BookmarkToggleResponse,
    BookmarkOut,
    BookmarksListResponse,
    BookmarkedQuestionOut,
    BookmarkMetaUpdateRequest,
)
from typing import List


router = APIRouter(prefix="/api", tags=["bookmarks"])


@router.post("/bookmarks/toggle", response_model=BookmarkToggleResponse)
def toggle(payload: BookmarkToggleRequest, current_user: dict = Depends(get_current_user)):
    """
    Idempotent toggle — calling it twice returns the question to its
    original state. The frontend uses the returned `bookmarked` flag
    to flip the button label without needing local state tracking.
    """

    with get_db_connection() as conn:
        bookmarked = toggle_bookmark(conn, current_user["user_id"], payload.question_id, payload.test_id)
        conn.commit()
    invalidate_user_dashboard(current_user["user_id"])

    return BookmarkToggleResponse(
        question_id=payload.question_id,
        bookmarked=bookmarked,
    )


@router.get("/bookmarks", response_model=BookmarksListResponse)
def list_bookmarks(current_user: dict = Depends(get_current_user)):
    """
    Returns all bookmarks for the currently logged-in user.
    """

    with get_db_connection() as conn:
        rows = get_bookmarks(conn, current_user["user_id"])

    return BookmarksListResponse(
        bookmarks=[
            BookmarkOut(
                question_id=row["question_id"],
                created_at=row["created_at"].isoformat() if row["created_at"] else None,
            )
            for row in rows
        ]
    )


@router.get("/user/bookmarked-questions", response_model=List[BookmarkedQuestionOut])
def list_bookmarked_questions(current_user: dict = Depends(get_current_user)):
    """
    Returns full question details (plus personal note & mastery_status) for all bookmarked questions.
    """

    with get_db_connection() as conn:
        rows = get_bookmarked_questions(conn, current_user["user_id"])

    return [BookmarkedQuestionOut(**row) for row in rows]


@router.patch("/bookmarks/{question_id}")
def patch_bookmark_meta(
    question_id: str,
    payload: BookmarkMetaUpdateRequest,
    current_user: dict = Depends(get_current_user),
):
    with get_db_connection() as conn:
        ok = update_bookmark_meta(
            conn,
            user_id=current_user["user_id"],
            question_id=question_id,
            note=payload.note,
            mastery_status=payload.mastery_status,
        )
        if not ok:
            raise HTTPException(status_code=404, detail="Bookmark not found.")
        conn.commit()
    return {"success": True}

