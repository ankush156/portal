"""
Pydantic schemas for API responses.

These models are the translation layer between raw DB rows
(snake_case, matching MySQL column names - see database/hierarchy.py)
and the JSON shape the frontend consumes (camelCase). Keeping this
in exactly one place means neither hierarchy.py nor home.js need to
know about the other's naming convention.

FastAPI validates and serializes through these automatically when
they're set as a route's response_model.
"""

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, alias_generators, Json
from typing import Literal


class CamelModel(BaseModel):
    """
    Base class that auto-generates camelCase aliases from
    snake_case field names, so every schema below gets the
    translation for free instead of listing Field(alias=...)
    on every single field.
    """

    model_config = ConfigDict(
        alias_generator=alias_generators.to_camel,
        populate_by_name=True,
    )


class SubjectOut(CamelModel):
    subject_id: int
    name: str


class SubSubjectOut(CamelModel):
    sub_subject_id: int
    subject_id: int
    name: str


class TopicOut(CamelModel):
    topic_id: int
    sub_subject_id: int
    name: str


class SubTopicOut(CamelModel):
    sub_topic_id: int
    topic_id: int
    name: str


class GenerateTestRequest(CamelModel):
    """
    Request body for POST /api/generate-test.

    subject_id is the only required field, matching the frontend's
    existing rule that only a subject must be picked before
    generating - the deeper three levels stay optional so a user
    can generate from any point in the hierarchy.
    """

    subject_id: int
    sub_subject_id: int | None = None
    topic_id: int | None = None
    sub_topic_id: int | None = None

    # Upper bound of 100 is a sanity limit, not a hard product
    # requirement - revisit if there's ever a real use case for
    # bigger generated tests.
    question_count: int = Field(gt=0, le=100)
    
    # Advanced Filters — use Literal so invalid values are rejected with 422
    # instead of silently falling through all if/elif chains.
    difficulty: Literal["easy", "medium", "hard"] | None = None
    rating: Literal["easy", "medium", "hard"] | None = None
    asked_in: str | None = None
    source: str | None = None
    history: Literal["unattempted", "mistakes", "watch_out"] | None = None
    popularity: Literal["most_attempted", "least_attempted"] | None = None


class QuestionOut(CamelModel):
    question_id: str
    subject_id: int | None = None
    # These three are nullable in the DB — questions may not have a full
    # hierarchy chain, so None is a valid value and must not crash Pydantic.
    sub_subject_id: int | None = None
    topic_id: int | None = None
    sub_topic_id: int | None = None

    # Legacy flat fields (optional for structured JSON questions)
    question: str | None = None
    option_a: str | None = None
    option_b: str | None = None
    option_c: str | None = None
    option_d: str | None = None
    correct_answer: str

    # Structured JSON fields
    question_type: str | None = "standard"
    section_name: str | None = None
    content_json: Json[dict | list] | dict | list | None = None
    content_json_hi: Json[dict | list] | dict | list | None = None
    options_json: Json[list] | list | None = None
    options_json_hi: Json[list] | list | None = None
    explanation_json: Json[list] | list | None = None
    explanation_json_hi: Json[list] | list | None = None

    explanation: str | None = None
    user_added_explanation: str | None = None
    user_added_explanation_updated_at: datetime | None = None
    user_given_rating: int | None = None
    user_given_rating_updated_at: datetime | None = None
    source: str | None = None
    asked_in: str | None = None
    test_id: str | None = None
    latest_attempt_id: str | None = None
    is_reported: bool = False
    is_active: bool = True


class HierarchyResponse(CamelModel):
    """
    The full flat hierarchy, returned in one round trip.
    Shape on the wire:
    {
      "subjects": [{ "subjectId": 1, "name": "..." }, ...],
      "subSubjects": [{ "subSubjectId": 5, "subjectId": 1, "name": "..." }, ...],
      "topics": [{ "topicId": 12, "subSubjectId": 5, "name": "..." }, ...],
      "subTopics": [{ "subTopicId": 30, "topicId": 12, "name": "..." }, ...]
    }
    """

    subjects: list[SubjectOut]
    sub_subjects: list[SubSubjectOut]
    topics: list[TopicOut]
    sub_topics: list[SubTopicOut]
