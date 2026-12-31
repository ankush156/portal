from fastapi import APIRouter, Depends, HTTPException
from auth import get_current_user, require_moderator
import logging
from database.database import get_db_connection
from database.reports import insert_report, get_all_reports, mark_report_solved
from schemas.reports import SubmitReportRequest, ReportResponse
from typing import List, Optional, Literal

router = APIRouter(prefix="/api", tags=["reports"])

@router.post("/reports")
def submit_report(payload: SubmitReportRequest, current_user: dict = Depends(get_current_user)):
    """
    Submit a new question report.
    """
    with get_db_connection() as conn:
        report_id = insert_report(
            conn, 
            question_id=payload.question_id, 
            user_id=current_user["user_id"], 
            reason=payload.reason, 
            comments=payload.comments
        )
        conn.commit()

    return {"success": True, "report_id": report_id}

@router.get("/reports", response_model=List[ReportResponse])
def get_reports(status: Optional[Literal["pending", "solved"]] = None, user=Depends(require_moderator)):
    """
    Get all reported questions, optionally filtered by status (pending|solved).
    """
    with get_db_connection() as conn:
        reports = get_all_reports(conn, status=status)
    return reports

@router.patch("/reports/{report_id}/solve")
def solve_report(report_id: str, user=Depends(require_moderator)):
    """
    Marks a report as solved.
    """
    with get_db_connection() as conn:
        mark_report_solved(conn, report_id)
        conn.commit()
        logging.getLogger("portal.audit").warning("report solved actor=%s report=%r", user["user_id"], report_id)
    return {"success": True}
