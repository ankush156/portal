"""
Schemas for test generation and test retrieval responses.

GenerateTestResponse — returned by POST /api/generate-test.
  Includes test_id (UUID string) and next_attempt_no (always 1 for a
  freshly generated test) so home.js can build the URL immediately
  without a second round trip.

GetTestResponse — returned by GET /api/tests/{test_id}.
  Same question list + next_attempt_no computed server-side from the
  count of existing attempts. The test page calls this on load to get
  its data without relying on sessionStorage.
"""

from schemas import CamelModel, QuestionOut
from typing import Optional


class GenerateTestResponse(CamelModel):
    """
    test_id        — UUID string, exposed in the URL /tests/{test_id}
    next_attempt_no — always 1 for a freshly generated test
    questions      — may be fewer than requested if the pool was smaller
    """

    test_id: str
    next_attempt_no: int = 1
    questions: list[QuestionOut]


class GetTestResponse(CamelModel):
    """
    Returned by GET /api/tests/{test_id}.

    next_attempt_no — existing attempt count + 1. The test page reads
    this to update the URL on load and again on retake.
    """

    test_id: str
    test_name: Optional[str] = None
    next_attempt_no: int
    is_mock_test: bool = False
    collection_mock: bool = False
    can_retry: bool = True
    companion: dict | None = None
    questions: list[QuestionOut]
