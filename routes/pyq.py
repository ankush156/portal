"""
Backend routes for Previous Year Question (PYQ) tests and questions.
"""

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from typing import Optional, List, Dict, Any
from auth import get_current_user
from database.database import get_db_connection
from database.ttl_cache import get_or_set

router = APIRouter(prefix="/api/pyq", tags=["pyq"])


@router.get("/summary")
def get_pyq_summary(current_user: dict = Depends(get_current_user)):
    """
    Returns top-level PYQ summary stats for the currently logged-in user.
    """
    uid = current_user["user_id"]
    with get_db_connection() as conn:
        cur = conn.cursor(dictionary=True)
        cur.execute("SELECT COUNT(*) AS total_papers FROM pyq_tests")
        total_papers = int((cur.fetchone() or {}).get("total_papers") or 0)

        cur.execute(
            """
            SELECT
                COUNT(DISTINCT test_id) AS papers_attempted,
                ROUND(AVG(score), 1) AS avg_score
            FROM pyq_test_attempts
            WHERE user_id = %s AND submitted_at IS NOT NULL
            """,
            (uid,),
        )
        row = cur.fetchone() or {}
        if not row.get("papers_attempted"):
            cur.execute(
                """
                SELECT
                    COUNT(DISTINCT test_id) AS papers_attempted,
                    ROUND(AVG(score), 1) AS avg_score
                FROM pyq_test_attempts
                WHERE user_id = %s
                """,
                (uid,),
            )
            row = cur.fetchone() or {}
        cur.close()

    return {
        "total_papers": total_papers,
        "papers_attempted": int(row.get("papers_attempted") or 0),
        "avg_score": float(row["avg_score"]) if row.get("avg_score") is not None else 0.0,
    }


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


@router.get("/tests")
def get_pyq_tests(
    org: Optional[str] = "SSC",
    exam: Optional[str] = "CGL",
    tier: Optional[int] = None,
    year: Optional[int] = None,
    section: Optional[str] = None,
    current_user: dict = Depends(get_current_user),
):
    """
    Returns filtered tests along with user attempt status.
    """
    user_id = current_user["user_id"]
    conditions = ["1=1"]
    params: List[Any] = []

    if org:
        conditions.append("t.organisation = %s")
        params.append(org)
    if exam:
        conditions.append("t.exam_name = %s")
        params.append(exam)
    if tier:
        conditions.append("t.tier = %s")
        params.append(tier)
    if year:
        conditions.append("t.year = %s")
        params.append(year)

    where_clause = " AND ".join(conditions)

    with get_db_connection() as conn:
        cursor = conn.cursor(dictionary=True)

        if section:
            # Check tests having questions for this specific section
            query = f"""
                SELECT 
                    t.test_id, t.name, t.organisation, t.exam_name, t.tier, t.year, t.held_on, t.shift,
                    25 as total_questions,
                    50 as total_marks,
                    15 as duration_minutes,
                    a.attempt_id,
                    a.score as user_score,
                    a.started_at,
                    a.submitted_at
                FROM pyq_tests t
                JOIN (
                    SELECT DISTINCT test_id FROM pyq_questions WHERE section_name = %s
                ) sec ON t.test_id = sec.test_id
                LEFT JOIN pyq_test_attempts a 
                    ON t.test_id = a.test_id AND a.user_id = %s AND (a.section_filter = %s OR a.section_filter IS NULL)
                WHERE {where_clause}
                ORDER BY t.held_on DESC, t.year DESC, t.shift ASC
            """
            cursor.execute(query, [section, user_id, section] + params)
        else:
            query = f"""
                SELECT 
                    t.test_id, t.name, t.organisation, t.exam_name, t.tier, t.year, t.held_on, t.shift,
                    t.duration_minutes,
                    100 as total_questions,
                    200 as total_marks,
                    a.attempt_id,
                    a.score as user_score,
                    a.started_at,
                    a.submitted_at
                FROM pyq_tests t
                LEFT JOIN pyq_test_attempts a 
                    ON t.test_id = a.test_id AND a.user_id = %s AND a.section_filter IS NULL
                WHERE {where_clause}
                ORDER BY t.held_on DESC, t.year DESC, t.shift ASC
            """
            cursor.execute(query, [user_id] + params)

        rows = cursor.fetchall()
        cursor.close()

    formatted = []
    for r in rows:
        status = "not_attempted"
        if r["submitted_at"]:
            status = "completed"
        elif r["started_at"]:
            status = "in_progress"

        formatted.append({
            "test_id": r["test_id"],
            "name": r["name"],
            "organisation": r["organisation"],
            "exam_name": r["exam_name"],
            "tier": r["tier"],
            "year": r["year"],
            "held_on": str(r["held_on"]) if r["held_on"] else None,
            "shift": r["shift"],
            "duration_minutes": r["duration_minutes"] or 60,
            "total_questions": r["total_questions"],
            "total_marks": r["total_marks"],
            "status": status,
            "user_score": float(r["user_score"]) if r["user_score"] is not None else None,
            "attempt_id": r["attempt_id"]
        })

    return {"tests": formatted, "total": len(formatted)}


@router.get("/tests/{test_id}")
def get_pyq_test_detail(test_id: str, section: Optional[str] = None):
    """
    Returns test details and its questions.
    """
    with get_db_connection() as conn:
        cursor = conn.cursor(dictionary=True)

        cursor.execute("SELECT * FROM pyq_tests WHERE test_id = %s", (test_id,))
        test = cursor.fetchone()
        if not test:
            cursor.close()
            raise HTTPException(status_code=404, detail="Test not found")

        if section:
            cursor.execute("""
                SELECT * FROM pyq_questions 
                WHERE test_id = %s AND section_name = %s
                ORDER BY question_id
            """, (test_id, section))
        else:
            cursor.execute("""
                SELECT * FROM pyq_questions 
                WHERE test_id = %s
                ORDER BY section_name, question_id
            """, (test_id,))

        questions = cursor.fetchall()
        cursor.close()

    return {
        "test": {
            "test_id": test["test_id"],
            "name": test["name"],
            "organisation": test["organisation"],
            "exam_name": test["exam_name"],
            "tier": test["tier"],
            "year": test["year"],
            "held_on": str(test["held_on"]) if test["held_on"] else None,
            "shift": test["shift"],
            "duration_minutes": 15 if section else (test["duration_minutes"] or 60),
            "total_questions": len(questions)
        },
        "questions": questions
    }
