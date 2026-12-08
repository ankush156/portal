"""
Schemas for question bookmark endpoints.

Bookmarks are persistent and cross-attempt — they live on
question_bookmarks, not on test_attempt_answers. Toggling a bookmark
fires an immediate API call rather than being batched with submission.
"""

from typing import Literal, Optional
from schemas import CamelModel, QuestionOut


class BookmarkToggleRequest(CamelModel):
    """
    Body for POST /api/bookmarks/toggle.
    user_id defaults to 1 for the single-user setup.
    """

    user_id: int = 1
    question_id: str
    test_id: str | None = None


class BookmarkToggleResponse(CamelModel):
    """
    bookmarked — True if the question is now bookmarked,
    False if it was just removed. Lets the frontend update
    the button state without a separate GET.
    """

    question_id: str
    bookmarked: bool


class BookmarkOut(CamelModel):
    question_id: str
    created_at: str  # ISO string


class BookmarksListResponse(CamelModel):
    bookmarks: list[BookmarkOut]


class BookmarkedQuestionOut(QuestionOut):
    note: Optional[str] = None
    mastery_status: str = "review"


class BookmarkMetaUpdateRequest(CamelModel):
    note: Optional[str] = None
    mastery_status: Optional[Literal["review", "mastered"]] = None
