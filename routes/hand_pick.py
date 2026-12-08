"""
Hand Pick routes — Custom Mock Tests.

GET    /api/hand-pick                               — list all custom tests for the user
POST   /api/hand-pick                               — create a new empty custom test
GET    /api/hand-pick/{id}                          — get details + questions of a custom test
DELETE /api/hand-pick/{id}                          — delete a custom test
POST   /api/hand-pick/{id}/add-question             — add a question to the test
DELETE /api/hand-pick/{id}/questions/{question_id}  — remove a question from the test
POST   /api/hand-pick/{id}/move-question            — move a question to another test
POST   /api/hand-pick/{id}/start-test               — create a graded test session (random order)
POST   /api/hand-pick/{id}/start-practice           — create a practice session (random order)
"""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from typing import Optional

from auth import get_current_user
from database.database import get_db_connection
from database.hand_pick import (
    create_custom_mock_test,
    get_all_custom_mock_tests,
    get_custom_mock_test_by_id,
    get_custom_mock_test_questions,
    add_question_to_custom_test,
    remove_question_from_custom_test,
    move_question_between_custom_tests,
    get_random_question_ids_from_custom_test,
    delete_custom_mock_test,
)
from database.models import get_or_create_subject
from database.tests import create_test, insert_test_questions

router = APIRouter(prefix="/api/hand-pick", tags=["hand-pick"])


# ── Pydantic models ────────────────────────────────────────────


class CreateCustomTestRequest(BaseModel):
    name: str
    category: str
    subject: str          # subject name (we resolve to ID server-side)


class AddQuestionRequest(BaseModel):
    question_id: str


class MoveQuestionRequest(BaseModel):
    question_id: str
    to_custom_mock_test_id: str


# ── Endpoints ──────────────────────────────────────────────────


@router.get("")
def list_custom_tests(current_user: dict = Depends(get_current_user)):
    """Returns all custom mock tests for the current user."""
    with get_db_connection() as conn:
        tests = get_all_custom_mock_tests(conn, user_id=current_user["user_id"])

    result = []
    for t in tests:
        result.append({
            "custom_mock_test_id": t["custom_mock_test_id"],
            "name": t["name"],
            "category": t["category"],
            "subject_name": t["subject_name"],
            "subject_id": t["subject_id"],
            "total_questions": t["total_questions"],
            "created_at": t["created_at"].isoformat() if t["created_at"] else None,
        })

    # Collect unique subjects for the subject strip on the dashboard
    subjects = sorted({t["subject_name"] for t in result})
    categories = sorted({t["category"] for t in result})

    return {"custom_tests": result, "subjects": subjects, "categories": categories}


@router.post("")
def create_custom_test(payload: CreateCustomTestRequest, current_user: dict = Depends(get_current_user)):
    """Creates a new empty custom mock test."""
    if not payload.name.strip():
        raise HTTPException(status_code=400, detail="Test name cannot be empty.")
    if not payload.category.strip():
        raise HTTPException(status_code=400, detail="Category cannot be empty.")
    if not payload.subject.strip():
        raise HTTPException(status_code=400, detail="Subject cannot be empty.")

    with get_db_connection() as conn:
        subject_id = get_or_create_subject(conn, payload.subject.strip())
        custom_mock_test_id = create_custom_mock_test(
            conn,
            user_id=current_user["user_id"],
            name=payload.name.strip(),
            category=payload.category.strip(),
            subject_id=subject_id,
        )
        conn.commit()

    return {"success": True, "custom_mock_test_id": custom_mock_test_id}


@router.get("/{custom_mock_test_id}")
def get_custom_test(custom_mock_test_id: str, current_user: dict = Depends(get_current_user)):
    """Returns details and the question list for a specific custom mock test."""
    with get_db_connection() as conn:
        meta = get_custom_mock_test_by_id(conn, custom_mock_test_id, user_id=current_user["user_id"])
        if not meta:
            raise HTTPException(status_code=404, detail="Custom test not found.")

        questions = get_custom_mock_test_questions(conn, custom_mock_test_id)

    # Serialize datetime fields
    meta["created_at"] = meta["created_at"].isoformat() if meta["created_at"] else None
    for q in questions:
        q["added_at"] = q["added_at"].isoformat() if q.get("added_at") else None
        if q.get("user_added_explanation_updated_at"):
            q["user_added_explanation_updated_at"] = q["user_added_explanation_updated_at"].isoformat()

    return {"meta": meta, "questions": questions}


@router.delete("/{custom_mock_test_id}")
def delete_custom_test(custom_mock_test_id: str, current_user: dict = Depends(get_current_user)):
    """Deletes a custom mock test and all its question links."""
    with get_db_connection() as conn:
        deleted = delete_custom_mock_test(conn, custom_mock_test_id, user_id=current_user["user_id"])
        if not deleted:
            raise HTTPException(status_code=404, detail="Custom test not found.")
        conn.commit()
    return {"success": True}


@router.post("/{custom_mock_test_id}/add-question")
def add_question(custom_mock_test_id: str, payload: AddQuestionRequest, current_user: dict = Depends(get_current_user)):
    """Adds a question to a custom mock test."""
    with get_db_connection() as conn:
        # Verify test exists and is owned by user
        meta = get_custom_mock_test_by_id(conn, custom_mock_test_id, user_id=current_user["user_id"])
        if not meta:
            raise HTTPException(status_code=404, detail="Custom test not found.")

        added = add_question_to_custom_test(conn, custom_mock_test_id, payload.question_id)
        conn.commit()

    if not added:
        return {"success": False, "message": "Question is already in this test."}
    return {"success": True, "message": "Question added successfully."}


@router.delete("/{custom_mock_test_id}/questions/{question_id}")
def remove_question(custom_mock_test_id: str, question_id: str, current_user: dict = Depends(get_current_user)):
    """Removes a question from a custom mock test."""
    with get_db_connection() as conn:
        meta = get_custom_mock_test_by_id(conn, custom_mock_test_id, user_id=current_user["user_id"])
        if not meta:
            raise HTTPException(status_code=404, detail="Custom test not found.")

        removed = remove_question_from_custom_test(conn, custom_mock_test_id, question_id)
        conn.commit()

    if not removed:
        raise HTTPException(status_code=404, detail="Question not found in this test.")
    return {"success": True}


@router.post("/{custom_mock_test_id}/move-question")
def move_question(custom_mock_test_id: str, payload: MoveQuestionRequest, current_user: dict = Depends(get_current_user)):
    """Moves a question from this test to another custom test."""
    if custom_mock_test_id == payload.to_custom_mock_test_id:
        raise HTTPException(status_code=400, detail="Source and destination tests are the same.")

    uid = current_user["user_id"]
    with get_db_connection() as conn:
        # Verify both tests exist and are owned by the user
        from_meta = get_custom_mock_test_by_id(conn, custom_mock_test_id, user_id=uid)
        to_meta   = get_custom_mock_test_by_id(conn, payload.to_custom_mock_test_id, user_id=uid)
        if not from_meta:
            raise HTTPException(status_code=404, detail="Source custom test not found.")
        if not to_meta:
            raise HTTPException(status_code=404, detail="Destination custom test not found.")

        moved = move_question_between_custom_tests(
            conn,
            from_test_id=custom_mock_test_id,
            to_test_id=payload.to_custom_mock_test_id,
            question_id=payload.question_id,
        )
        conn.commit()

    if not moved:
        raise HTTPException(status_code=404, detail="Question not found in the source test.")
    return {"success": True}


@router.post("/{custom_mock_test_id}/start-test")
def start_custom_test(custom_mock_test_id: str, current_user: dict = Depends(get_current_user)):
    """
    Creates a graded test session from a custom mock test (random question order).
    Returns test_id so the frontend can redirect to /tests/{test_id}.
    """
    with get_db_connection() as conn:
        meta = get_custom_mock_test_by_id(conn, custom_mock_test_id, user_id=current_user["user_id"])
        if not meta:
            raise HTTPException(status_code=404, detail="Custom test not found.")
        if meta["total_questions"] == 0:
            raise HTTPException(status_code=400, detail="Cannot start a test with 0 questions.")

        question_ids = get_random_question_ids_from_custom_test(conn, custom_mock_test_id)

        test_id = create_test(
            conn,
            subject_id=meta["subject_id"],
            sub_subject_id=None,
            topic_id=None,
            sub_topic_id=None,
            question_count=len(question_ids),
            mock_test_id=None,
        )

        # Tag this test with the custom_mock_test_id so analysis can trace back
        cursor = conn.cursor()
        cursor.execute(
            "UPDATE tests SET custom_mock_test_id = %s WHERE test_id = %s",
            (custom_mock_test_id, test_id)
        )
        cursor.close()

        insert_test_questions(conn, test_id=test_id, question_ids=question_ids)
        conn.commit()

    return {"test_id": test_id, "next_attempt_no": 1}


@router.get("/{custom_mock_test_id}/practice-questions")
def get_practice_questions(custom_mock_test_id: str, current_user: dict = Depends(get_current_user)):
    """
    Returns the questions for a custom mock test in a random order.
    Nothing is written to the database — the frontend runs the practice
    session entirely in memory.
    """
    with get_db_connection() as conn:
        meta = get_custom_mock_test_by_id(conn, custom_mock_test_id, user_id=current_user["user_id"])
        if not meta:
            raise HTTPException(status_code=404, detail="Custom test not found.")
        if meta["total_questions"] == 0:
            raise HTTPException(status_code=400, detail="Cannot start practice with 0 questions.")

        questions = get_custom_mock_test_questions(conn, custom_mock_test_id)

    # Shuffle in Python (no DB involvement)
    import random
    random.shuffle(questions)

    # Serialize datetime fields
    for q in questions:
        if q.get("added_at"):
            q["added_at"] = q["added_at"].isoformat()
        if q.get("user_added_explanation_updated_at"):
            q["user_added_explanation_updated_at"] = q["user_added_explanation_updated_at"].isoformat()

    return {
        "test_name": meta["name"],
        "subject_name": meta["subject_name"],
        "category": meta["category"],
        "questions": questions,
    }
