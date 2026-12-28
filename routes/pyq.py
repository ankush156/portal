"""
Backend routes for Previous Year Question (PYQ) tests and questions.
"""

from fastapi import Header, APIRouter, Depends, Response
from typing import Literal, Optional, Dict, Any
from database import pyq_sessions as sessions
from schemas.attempts import AttemptAnswerIn
from pydantic import BaseModel, Field
from auth import get_current_user
from database.database import get_db_connection
from database.ttl_cache import get_or_set

router = APIRouter(prefix="/api/pyq", tags=["pyq"])


@router.get("/summary")
def summary(current_user: dict = Depends(get_current_user)):
    with get_db_connection() as conn:
        return sessions._one(conn, """SELECT (SELECT count(*) FROM pyq_tests) total_papers,
            count(distinct paper) papers_attempted,coalesce(avg((result->>'score')::float),0) avg_score
            FROM pyq_sessions WHERE user_id=%s AND submitted IS NOT NULL""",(current_user["user_id"],))


@router.get("/meta")
def get_pyq_metadata(response: Response):
    """
    Returns available organisations, exam types, tiers, and years (cached 5 minutes).
    """
    response.headers["Cache-Control"] = "public, max-age=1800"

    def _load():
        with get_db_connection() as conn:
            cursor = conn.cursor(dictionary=True)
            cursor.execute("""
                SELECT 
                    organisation, 
                    exam_name, 
                    tier, 
                    year, 
                    COUNT(*) as test_count
                FROM pyq_tests
                GROUP BY organisation, exam_name, tier, year
                ORDER BY organisation, exam_name, tier, year DESC
            """)
            rows = cursor.fetchall()
            cursor.close()

        # Structure data: { "SSC": { "CGL": { "years": [...], "tiers": [...] } } }
        meta: Dict[str, Dict[str, Any]] = {}
        for r in rows:
            org = r["organisation"] or "SSC"
            exam = r["exam_name"] or "OTHER"
            if org not in meta:
                meta[org] = {}
            if exam not in meta[org]:
                meta[org][exam] = {"years": set(), "tiers": set(), "total_tests": 0}

            if r["year"]:
                meta[org][exam]["years"].add(r["year"])
            if r["tier"]:
                meta[org][exam]["tiers"].add(r["tier"])
            meta[org][exam]["total_tests"] += r["test_count"]

        for org in meta:
            for exam in meta[org]:
                meta[org][exam]["years"] = sorted(list(meta[org][exam]["years"]), reverse=True)
                meta[org][exam]["tiers"] = sorted(list(meta[org][exam]["tiers"]))

        return {"metadata": meta}

    return get_or_set("pyq_meta:all", 1800, _load)


@router.get("/sections")
def get_pyq_sections(response: Response, exam_name: Optional[str] = None):
    """
    Returns the standard 4 sections with test and question counts (cached 5 minutes).
    """
    response.headers["Cache-Control"] = "public, max-age=1800"
    cache_key = f"pyq_sections:{exam_name or ''}"

    def _load():
        with get_db_connection() as conn:
            cursor = conn.cursor(dictionary=True)
            if exam_name:
                cursor.execute("""
                    SELECT 
                        q.section_name, 
                        COUNT(DISTINCT q.test_id) as test_count,
                        COUNT(q.question_id) as question_count
                    FROM pyq_questions q
                    JOIN pyq_tests t ON q.test_id = t.test_id
                    WHERE t.exam_name = %s
                    GROUP BY q.section_name
                """, (exam_name,))
            else:
                cursor.execute("""
                    SELECT 
                        section_name, 
                        COUNT(DISTINCT test_id) as test_count,
                        COUNT(question_id) as question_count
                    FROM pyq_questions
                    GROUP BY section_name
                """)
            rows = cursor.fetchall()
            cursor.close()

        display_mapping = {
            "Quantitative Aptitude": {
                "title": "Quantitative Aptitude (Maths)",
                "key": "maths",
                "icon": "12\n34"
            },
            "General Intelligence and Reasoning": {
                "title": "Reasoning",
                "key": "reasoning",
                "icon": "🧠"
            },
            "English Language & Comprehension": {
                "title": "English",
                "key": "english",
                "icon": "📝"
            },
            "General Awareness": {
                "title": "General Awareness (GS)",
                "key": "gs",
                "icon": "🌍"
            }
        }

        sections = []
        for r in rows:
            name = r["section_name"]
            if name in display_mapping:
                info = display_mapping[name]
                sections.append({
                    "section_name": name,
                    "display_title": info["title"],
                    "key": info["key"],
                    "icon": info["icon"],
                    "test_count": r["test_count"],
                    "question_count": r["question_count"]
                })

        sort_order = ["reasoning", "gs", "maths", "english"]
        sections.sort(key=lambda s: sort_order.index(s["key"]) if s["key"] in sort_order else 99)

        return {"sections": sections}

    return get_or_set(cache_key, 1800, _load)


@router.get("/catalogue")
def catalogue(org: str = "", exam: str = "", current_user: dict = Depends(get_current_user)):
    with get_db_connection() as conn:
        return sessions.catalogue(conn,current_user["user_id"],org,exam)


@router.get("/setup/{paper}")
def setup(paper: str, section: str = "", current_user: dict = Depends(get_current_user)):
    with get_db_connection() as conn:
        return sessions.setup(conn,current_user["user_id"],paper,section)


class Settings(BaseModel):
    key: str = Field(min_length=1, max_length=100)
    seconds: dict[str,int]
    language: Literal["en","hi"]


@router.post("/start/{paper}")
def start(paper: str, settings: Settings, section: str = "", current_user: dict = Depends(get_current_user),
          x_mock_device: str = Header(default="")):
    with get_db_connection() as conn:
        rid = sessions.start(conn,current_user["user_id"],paper,section,x_mock_device,settings.model_dump())
        conn.commit()
        return {"id":rid}


class DraftAnswer(AttemptAnswerIn):
    review: bool = False


class Draft(BaseModel):
    answers: list[DraftAnswer]
    current_index: int
    release: bool = False
    advance: str | None = None
    language: Literal["en","hi"] | None = None


@router.patch("/runs/{rid}/draft")
def draft(rid: str, payload: Draft, current_user: dict = Depends(get_current_user),
          x_mock_device: str = Header(default="")):
    with get_db_connection() as conn:
        result = sessions.save(conn,current_user["user_id"],rid,x_mock_device,
                               [a.model_dump() for a in payload.answers],payload.current_index,payload.release,payload.advance,payload.language)
        conn.commit()
        return result
