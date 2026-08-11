from fastapi import APIRouter, HTTPException
from database.database import get_db_connection
from database.reports import insert_report, get_all_reports, mark_report_solved
from schemas.reports import SubmitReportRequest, ReportResponse
from typing import List, Optional

router = APIRouter(prefix="/api", tags=["reports"])

@router.post("/reports")
def submit_report(payload: SubmitReportRequest):
    """
    Submit a new question report.
    """
    with get_db_connection() as conn:
        # hardcoded user_id=1 for now as everywhere else
        report_id = insert_report(
            conn, 
            question_id=payload.question_id, 
            user_id=1, 
            reason=payload.reason, 
            comments=payload.comments
        )
        conn.commit()

    return {"success": True, "report_id": report_id}

@router.get("/reports", response_model=List[ReportResponse])
def get_reports(status: Optional[str] = None):
    """
    Get all reported questions, optionally filtered by status (pending|solved).
    """
    with get_db_connection() as conn:
        reports = get_all_reports(conn, status=status)
    return reports

@router.patch("/reports/{report_id}/solve")
def solve_report(report_id: str):
    """
    Marks a report as solved.
    """
    with get_db_connection() as conn:
        mark_report_solved(conn, report_id)
        conn.commit()
    return {"success": True}
