"""
Question-domain routes.

Currently just the hierarchy endpoint the Home page's custom
quiz generator uses to populate its four cascading dropdowns.
This file is intentionally thin: no SQL, no response-shaping
logic - it opens a connection, calls the read functions in
database/hierarchy.py, and hands the raw rows to the Pydantic
schema for serialization.
"""

from fastapi import APIRouter, Response, Depends
from auth import get_current_user, require_admin, require_moderator
import logging

audit = logging.getLogger("portal.audit")

from database.database import get_db_connection
from database.hierarchy import (
    get_all_subjects,
    get_all_sub_subjects,
    get_all_topics,
    get_all_sub_topics,
)
from database.ttl_cache import get_or_set
from schemas import HierarchyResponse


router = APIRouter(prefix="/api", tags=["questions"])


@router.get("/hierarchy", response_model=HierarchyResponse)
def get_hierarchy(response: Response):
    """
    Returns the full subject -> sub_subject -> topic -> sub_topic
    hierarchy as four flat, ID-linked arrays in a single response,
    cached in memory for 5 minutes.
    """
    response.headers["Cache-Control"] = "public, max-age=1800"

    def _load():
        with get_db_connection() as conn:
            return HierarchyResponse(
                subjects=get_all_subjects(conn),
                sub_subjects=get_all_sub_subjects(conn),
                topics=get_all_topics(conn),
                sub_topics=get_all_sub_topics(conn),
            )

    return get_or_set("hierarchy:all", 1800, _load)


from schemas.questions import UpdateQuestionNoteRequest, UpdateQuestionRatingRequest
from database.questions import update_user_explanation, update_user_rating

@router.put("/questions/{question_id}/notes")
def update_question_notes(question_id: str, request: UpdateQuestionNoteRequest, user=Depends(get_current_user)):
    """
    Updates the user_added_explanation for a specific question.
    """
    with get_db_connection() as conn:
        update_user_explanation(conn, question_id, request.user_added_explanation)
        conn.commit()
        return {"success": True}

@router.put("/questions/{question_id}/rating")
def update_question_rating(question_id: str, request: UpdateQuestionRatingRequest, user=Depends(get_current_user)):
    """
    Updates the user_given_rating for a specific question.
    """
    with get_db_connection() as conn:
        update_user_rating(conn, question_id, request.user_given_rating)
        conn.commit()
        return {"success": True}

from schemas.questions import EditQuestionRequest
from database.choice_options import validate_choices
from database.questions import edit_question, soft_delete_question

@router.patch("/questions/{question_id}/edit")
def edit_question_route(question_id: str, request: EditQuestionRequest, user=Depends(require_moderator)):
    """
    Edits a question's core fields.
    """
    with get_db_connection() as conn:
        if request.options_json is not None or request.correct_answer.strip().lower() == "e":
            validated = validate_choices(request.model_dump(), 1)
            request.options_json = validated["options_json"]
            request.correct_answer = validated["correct_answer"]
        edit_question(
            conn, 
            question_id, 
            request.question, 
            request.option_a, 
            request.option_b, 
            request.option_c, 
            request.option_d, 
            request.correct_answer, 
            request.explanation,
            request.question_type,
            request.content_json,
            request.options_json,
            request.explanation_json
        )
        conn.commit()
        audit.warning("question edited actor=%s question=%r", user["user_id"], question_id)
        return {"success": True}

@router.delete("/questions/{question_id}")
def delete_question_route(question_id: str, user=Depends(require_admin)):
    """
    Soft-deletes a question.
    """
    with get_db_connection() as conn:
        soft_delete_question(conn, question_id)
        with_report = conn.cursor()
        try:
            with_report.execute(
                "UPDATE reported_questions SET status='solved', solved_at=NOW() WHERE question_id=%s AND status='pending'",
                (question_id,),
            )
        finally:
            with_report.close()
        conn.commit()
        audit.warning("question deleted actor=%s question=%r", user["user_id"], question_id)
        return {"success": True}
