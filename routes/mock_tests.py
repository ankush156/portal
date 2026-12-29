"""
Mock Tests routes.

GET  /api/mock-tests          — list all mock tests with attempt info
POST /api/mock-tests          — ingest a JSON payload to create a new mock test
POST /api/mock-tests/{id}/start — create a test session from a mock test, return test_id
"""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from typing import Any
import json

from auth import get_current_user
from database.database import get_db_connection
from database import mock_access as access
from database.ttl_cache import invalidate_prefix
from database.mock_tests import (
    get_all_mock_tests,
    get_mock_test_question_ids,
    insert_mock_test,
    link_mock_test_questions,
)
from database.choice_options import validate_choices, compatible
from database.tests import create_test, insert_test_questions
from database.models import (
    get_or_create_subject,
    get_or_create_sub_subject,
    get_or_create_topic,
    get_or_create_sub_topic,
    insert_question,
    get_existing_question_id,
)


router = APIRouter(prefix="/api", tags=["mock-tests"])


@router.get("/mock-tests")
def list_mock_tests(current_user: dict = Depends(get_current_user)):
    """
    Returns all mock tests accessible to the current user with subject name and attempt count.
    """
    with get_db_connection() as conn:
        collections = access.collections(conn.cursor(dictionary=True),current_user["user_id"])
        tests = get_all_mock_tests(conn, user_id=current_user["user_id"])

    # Filter out None before sorting to prevent TypeError in Python 3
    categories = sorted(set(t["category"] for t in tests if t["category"]))

    return {
        "collections": collections,
        "mock_tests": [
            {
                "mock_test_id": t["mock_test_id"],
                "collection_id": t["collection_id"],
                "mock_name": t["mock_name"],
                "category": t["category"],
                "subject_name": t["subject_name"],
                "total_questions": t["total_questions"],
                "attempt_count": t["attempt_count"],
                "latest_attempt_id": t.get("latest_attempt_id"),
                "latest_test_id": t.get("latest_test_id"),
                "latest_score": float(t["latest_score"]) if t.get("latest_score") is not None else None,
                "latest_accuracy": float(t["latest_accuracy"]) if t.get("latest_accuracy") is not None else None,
                "latest_answered_count": int(t["latest_answered_count"]) if t.get("latest_answered_count") is not None else None,
                "latest_started_at": t["latest_started_at"].isoformat() if t.get("latest_started_at") else None,
                "created_at": t["created_at"].isoformat() if t["created_at"] else None,
            }
            for t in tests
        ],
        "categories": categories,
    }


class IngestMockTestRequest(BaseModel):
    collection_id: str | None = None
    json_data: Any   # the raw parsed JSON from the textarea


@router.post("/mock-tests")
def ingest_mock_test(payload: IngestMockTestRequest, current_user: dict = Depends(get_current_user)):
    """
    Ingests a mock test from a JSON payload (pasted from textarea).
    1. Uses the top-level subject for the mock and each question's own subject for its hierarchy.
       Question subject GS maps to General Awareness. Legacy questions can inherit an academic mock subject. Parmar SSC 5.0 requires a question subject.
    2. Inserts questions into the questions table (skips duplicates).
    3. Creates a mock_test record.
    4. Links questions to the mock test in order.
    """
    data = payload.json_data

    if not isinstance(data,dict):
        raise HTTPException(400,"Expected one mock object per file.")
    # Validate required fields
    required = ["subject", "mock_name", "category", "questions"]
    for field in required:
        if field not in data:
            raise HTTPException(status_code=400, detail=f"Missing field: '{field}'")

    questions = data["questions"]
    if not isinstance(questions, list) or not questions:
        raise HTTPException(status_code=400, detail="'questions' array is empty.")

    with get_db_connection() as conn:
        # 1. Resolve hierarchy IDs (get or create)
        mock_subject = data["subject"]
        if not isinstance(mock_subject, str) or not mock_subject.strip():
            raise HTTPException(status_code=400, detail="A mock subject is required.")
        mock_subject = mock_subject.strip()
        owner_id=current_user["user_id"]
        if payload.collection_id:
            c=conn.cursor(dictionary=True)
            dest=access.access(c,payload.collection_id,owner_id,True)
            owner_id=dest['owner_id']
            mock_subject_id=dest['subject_id']
            subject=access.one(c,"SELECT name FROM subjects WHERE subject_id=%s",(mock_subject_id,))
            access.require(subject['name'].casefold()==mock_subject.casefold(),"JSON subject must match the destination collection.",400)
        else:
            mock_subject_id = get_or_create_subject(conn, mock_subject)
        subjects = {mock_subject: mock_subject_id}
        question_ids = []
        seen_ids = set()
        sub_subject_cache: dict[tuple[int, str], int] = {}
        topic_cache: dict[tuple[int, str], int] = {}
        sub_topic_cache: dict[tuple[int, str], int] = {}

        for idx, q in enumerate(questions):
            if not isinstance(q, dict):
                raise HTTPException(status_code=400, detail=f"Question #{idx + 1} must be an object.")
            validate_choices(q,idx+1)
            if q.get("content_json") is not None and not isinstance(q["content_json"],dict):
                raise HTTPException(400,f"Question #{idx+1}: content_json must be an object.")
            # Older exports omit the question subject. Explicit values are authoritative.
            name = q.get("subject", mock_subject)
            if not isinstance(name, str) or not name.strip():
                raise HTTPException(status_code=400, detail=f"Question #{idx + 1} has an invalid subject.")
            name = name.strip()
            if name.casefold() == "parmar ssc 5.0":
                raise HTTPException(status_code=400, detail=f"Question #{idx + 1} needs an academic subject such as GS. Parmar SSC 5.0 is a mock collection.")
            if name not in subjects:
                subjects[name] = get_or_create_subject(conn, name)
            subject_id = subjects[name]
            ss_name = q.get("sub_subject", "General")
            if name.casefold() in ("english", "englsih") and str(ss_name).casefold() == "vocabulary":
                ss_name = "Vocabulary"
            if (subject_id, ss_name) not in sub_subject_cache:
                sub_subject_cache[(subject_id, ss_name)] = get_or_create_sub_subject(conn, subject_id, ss_name)
            sub_subject_id = sub_subject_cache[(subject_id, ss_name)]

            t_name = q.get("topic", "General")
            if (sub_subject_id, t_name) not in topic_cache:
                topic_cache[(sub_subject_id, t_name)] = get_or_create_topic(conn, sub_subject_id, t_name)
            topic_id = topic_cache[(sub_subject_id, t_name)]

            st_name = q.get("sub_topic", "General")
            if (topic_id, st_name) not in sub_topic_cache:
                sub_topic_cache[(topic_id, st_name)] = get_or_create_sub_topic(conn, topic_id, st_name)
            sub_topic_id = sub_topic_cache[(topic_id, st_name)]

            # Build content_json if it was provided as flat fields (AI looseness)
            content_json = q.get("content_json") or {}
            if not content_json:
                if q.get("question_text"): content_json["text"] = q["question_text"]
                if q.get("preamble"): content_json["preamble"] = q["preamble"]
                if q.get("columns"): content_json["table_data"] = q["columns"]
                if q.get("statements"): content_json["statements"] = q["statements"]
                if q.get("assertion"): content_json["assertion"] = q["assertion"]
                if q.get("reason"): content_json["reason"] = q["reason"]
                if q.get("items"): content_json["items"] = q["items"]

            # Derive a text string for duplicate hashing / legacy column
            question_text = q.get("question")
            
            if not question_text:
                question_text = (
                    content_json.get("text") or 
                    content_json.get("preamble") or 
                    content_json.get("assertion")
                )
                
            if not question_text:
                # Ultimate fallback if no text field exists, use JSON string to prevent NoneType
                question_text = json.dumps(content_json) if content_json else json.dumps(q)

            # Single query duplicate check
            qid = get_existing_question_id(conn, sub_topic_id, question_text)
            if qid:
                cur=conn.cursor(dictionary=True)
                cur.execute("SELECT correct_answer,options_json,option_a,option_b,option_c,option_d FROM questions WHERE question_id=%s",(qid,))
                existing=cur.fetchone()
                cur.close()
                if not compatible(existing,q):
                    raise HTTPException(409,f"Question #{idx+1}: the same question already exists with different options or a different answer.")
            if not qid:
                correct_answer = q.get("correct_answer")
                if not correct_answer:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Question #{idx + 1} is missing the required 'correct_answer' field."
                    )
                qid = insert_question(conn, {
                    "subject_id":    subject_id,
                    "sub_subject_id": sub_subject_id,
                    "topic_id":      topic_id,
                    "sub_topic_id":  sub_topic_id,
                    "question":      question_text,
                    "option_a":      q.get("option_a", ""),
                    "option_b":      q.get("option_b", ""),
                    "option_c":      q.get("option_c", ""),
                    "option_d":      q.get("option_d", ""),
                    "correct_answer": correct_answer,
                    "explanation":   q.get("explanation"),
                    "user_added_explanation": q.get("user_added_explanation"),
                    "question_type": q.get("question_type", "standard"),
                    "content_json":  content_json if content_json else None,
                    "options_json":  q.get("options_json"),
                    "explanation_json": q.get("explanation_json"),
                    "user_given_rating": q.get("user_given_rating", 15),
                    "score":         q.get("score", 60.00),
                    "source":        q.get("source"),
                    "asked_in":      q.get("asked_in"),
                })

            # Skip duplicate question_ids within this mock test
            if qid not in seen_ids:
                seen_ids.add(qid)
                question_ids.append(qid)

        # 3. Create mock test record
        mock_test_id = insert_mock_test(
            conn,
            mock_name=data["mock_name"],
            category=data["category"],
            subject_id=mock_subject_id,
            total_questions=len(question_ids),
            user_id=owner_id,
        )

        # 4. Link questions in order
        link_mock_test_questions(conn, mock_test_id, question_ids)

        conn.commit()
        invalidate_prefix("hierarchy:")
        invalidate_prefix("filters_metadata:")

    return {
        "success": True,
        "mock_test_id": mock_test_id,
        "total_questions": len(question_ids),
    }


@router.delete("/mock-tests/{mock_test_id}")
def delete_mock_test_route(mock_test_id: str, current_user: dict = Depends(get_current_user)):
    """
    Archive a mock for all collaborators while retaining their test history.
    """
    with get_db_connection() as conn:
        c=conn.cursor(dictionary=True)
        access.check_mock(c,mock_test_id,current_user["user_id"],True)
        c.execute("UPDATE mock_tests SET is_active=false WHERE mock_test_id=%s",(mock_test_id,))
        was_soft=True
        conn.commit()

    return {"success": True, "soft_deleted": was_soft}


@router.post("/mock-tests/{mock_test_id}/start")
def start_mock_test(mock_test_id: str, current_user: dict = Depends(get_current_user)):
    """
    Creates a standard test session from a mock test.
    Returns test_id so the frontend can redirect to /tests/{test_id}.
    """
    uid = current_user["user_id"]
    with get_db_connection() as conn:
        access.check_mock(conn.cursor(dictionary=True),mock_test_id,uid)
        question_ids = get_mock_test_question_ids(conn, mock_test_id)

        if not question_ids:
            raise HTTPException(status_code=404, detail="Mock test not found.")

        # Fetch subject_id from the mock test
        cursor = conn.cursor()
        cursor.execute("SELECT subject_id FROM mock_tests WHERE mock_test_id = %s", (mock_test_id,))
        row = cursor.fetchone()
        cursor.close()

        if not row:
            raise HTTPException(status_code=404, detail="Mock test not found.")

        subject_id = row[0]

        test_id = create_test(
            conn,
            subject_id=subject_id,
            sub_subject_id=None,
            topic_id=None,
            sub_topic_id=None,
            question_count=len(question_ids),
            mock_test_id=mock_test_id,
        )

        conn.cursor().execute("UPDATE tests SET mock_runner_id=%s WHERE test_id=%s",(uid,test_id))
        insert_test_questions(conn, test_id=test_id, question_ids=question_ids)

        conn.commit()

    return {"test_id": test_id, "next_attempt_no": 1}


@router.get("/mock-collections/{cid}")
def collection_info(cid: str, current_user: dict = Depends(get_current_user)):
    with get_db_connection() as conn:
        return access.details(conn.cursor(dictionary=True),cid,current_user['user_id'])


@router.post("/mock-collections/{cid}")
def manage_collection(cid: str, body: dict, current_user: dict = Depends(get_current_user)):
    with get_db_connection() as conn:
        result=access.change(conn.cursor(dictionary=True),cid,current_user['user_id'],body)
        conn.commit()
        return result


@router.post("/mock-invite")
def accept_invitation(body: dict, current_user: dict = Depends(get_current_user)):
    with get_db_connection() as conn:
        result=access.invite(conn.cursor(dictionary=True),current_user['user_id'],str(body.get('token','')),body.get('accept') is True)
        conn.commit()
        return result


@router.post("/mock-session/{tid}/begin")
def begin_session(tid: str, current_user: dict = Depends(get_current_user)):
    with get_db_connection() as conn:
        access.guard_test(conn,tid,current_user['user_id'],'begin')
        conn.commit()
        return {"ok":True}
