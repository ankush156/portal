"""
Schemas for test attempt submission, retrieval, and history.
"""

from schemas import CamelModel


class AttemptAnswerIn(CamelModel):
    """
    One answer row sent from the frontend on test submit.

    selected_answer — None if the question was left unanswered.
    was_marked_review — True if ever flagged during the attempt,
        even if later unmarked.
    is_watch_out — True if flagged during the attempt. Can be
        toggled again post-submit via PATCH.
    """

    question_id: str
    selected_answer: str | None = None
    is_correct: bool
    was_marked_review: bool
    is_watch_out: bool
    time_spent_seconds: int


class SubmitAttemptRequest(CamelModel):
    """
    Full payload sent when the user submits a test.

    started_at — ISO 8601 string recorded by the frontend.
    time_taken — wall-clock total seconds (source of truth for duration).
    """

    test_id: str
    # user_id is intentionally NOT accepted from the client — it is
    # set server-side so no user can spoof another user's submissions.
    started_at: str
    time_taken: int
    section: str | None = None
    answers: list[AttemptAnswerIn]
    auto_expired: bool = False


class SubmitAttemptResponse(CamelModel):
    """Returned immediately after persist with computed stats."""

    attempt_id: str
    score: float
    correct_count: int
    incorrect_count: int
    unanswered_count: int
    total_questions: int
    accuracy: float
    completion_rate: float
    time_taken: int


class WatchOutUpdate(CamelModel):
    """Body for PATCH /api/attempts/{attempt_id}/answers/{question_id}/watch-out."""

    is_watch_out: bool


# ── Read schemas ──────────────────────────────────────────────


class AttemptAnswerOut(CamelModel):
    """One persisted answer row, returned to the analysis/solutions page."""

    question_id: str
    selected_answer: str | None
    is_correct: bool
    was_marked_review: bool
    is_watch_out: bool
    time_spent_seconds: int


class GetAttemptResponse(CamelModel):
    """
    Full attempt detail returned by GET /api/attempts/{attempt_id}.
    The analysis page uses this to render metrics and pre-populate
    the test screen with the user's original answers in Analysis Mode.
    """

    attempt_id: str
    test_id: str
    user_id: int
    started_at: str
    time_taken: int
    score: float
    correct_count: int
    incorrect_count: int
    unanswered_count: int
    total_questions: int
    accuracy: float
    completion_rate: float
    section_name: str | None = None
    companion: dict | None = None
    answers: list[AttemptAnswerOut]


class AttemptHistoryItemOut(CamelModel):
    """
    Lightweight attempt row used to build the history dropdown.
    attempt_no is 1-indexed position (1 = oldest, N = newest).
    """

    attempt_id: str
    attempt_no: int
    started_at: str
    score: float
    time_taken: int
    accuracy: float
    total_questions: int


class GetAttemptHistoryResponse(CamelModel):
    """Returned by GET /api/tests/{test_id}/attempts."""

    test_id: str
    attempts: list[AttemptHistoryItemOut]


class UserAttemptItemOut(CamelModel):
    can_retry: bool = True
    pyq_paper: str | None = None
    pyq_section: str | None = None
    companion_segment_id: str | None = None
    companion_attempt_no: int | None = None
    plan_title: str | None = None
    max_marks: float | None = None
    """Row representing a user's attempted test with subject names."""
    attempt_id: str
    test_id: str
    started_at: str
    time_taken: int
    score: float
    correct_count: int
    incorrect_count: int
    unanswered_count: int
    total_questions: int
    accuracy: float
    completion_rate: float
    subject_name: str
    sub_subject_name: str | None
    topic_name: str | None
    mock_name: str | None = None


class GetUserAttemptsResponse(CamelModel):
    """Returned by GET /api/user/attempts."""
    attempts: list[UserAttemptItemOut]
