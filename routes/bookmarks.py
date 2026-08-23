"""
Bookmark routes.

POST /api/bookmarks/toggle — adds or removes a bookmark for a question.
    Returns the new bookmarked state so the frontend can update the
    button without a separate GET.

GET /api/bookmarks — returns all bookmarks for a user. Called on test
    page load to pre-populate the bookmark button state for each
    question in the current test.
"""

from fastapi import APIRouter

from database.database import get_db_connection
from database.bookmarks import toggle_bookmark, get_bookmarks, get_bookmarked_questions
from schemas.bookmarks import (
    BookmarkToggleRequest,
    BookmarkToggleResponse,
    BookmarkOut,
    BookmarksListResponse,
)
from schemas import QuestionOut
from typing import List


router = APIRouter(prefix="/api", tags=["bookmarks"])


@router.post("/bookmarks/toggle", response_model=BookmarkToggleResponse)
def toggle(payload: BookmarkToggleRequest):
    """
    Idempotent toggle — calling it twice returns the question to its
    original state. The frontend uses the returned `bookmarked` flag
    to flip the button label without needing local state tracking.
    """

    with get_db_connection() as conn:
        bookmarked = toggle_bookmark(conn, payload.user_id, payload.question_id, payload.test_id)
        conn.commit()

    return BookmarkToggleResponse(
        question_id=payload.question_id,
        bookmarked=bookmarked,
    )


@router.get("/bookmarks", response_model=BookmarksListResponse)
def list_bookmarks(user_id: int = 1):
    """
    Returns all bookmarks for the given user (defaults to user 1).
    The test page calls this on load to know which questions are
    already bookmarked before the user interacts with any button.
    """

    with get_db_connection() as conn:
        rows = get_bookmarks(conn, user_id)

    return BookmarksListResponse(
        bookmarks=[
            BookmarkOut(
                question_id=row["question_id"],
                created_at=row["created_at"].isoformat() if row["created_at"] else None,
            )
            for row in rows
        ]
    )


@router.get("/user/bookmarked-questions", response_model=List[QuestionOut])
def list_bookmarked_questions(user_id: int = 1):
    """
    Returns full question details for all bookmarked questions for a user.
    """

    with get_db_connection() as conn:
        rows = get_bookmarked_questions(conn, user_id)

    return [QuestionOut(**row) for row in rows]

