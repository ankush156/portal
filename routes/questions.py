"""
Question-domain routes.

Currently just the hierarchy endpoint the Home page's custom
quiz generator uses to populate its four cascading dropdowns.
This file is intentionally thin: no SQL, no response-shaping
logic - it opens a connection, calls the read functions in
database/hierarchy.py, and hands the raw rows to the Pydantic
schema for serialization.
"""

from fastapi import APIRouter

from database.database import get_db_connection
from database.hierarchy import (
    get_all_subjects,
    get_all_sub_subjects,
    get_all_topics,
    get_all_sub_topics,
)
from schemas import HierarchyResponse


router = APIRouter(prefix="/api", tags=["questions"])


@router.get("/hierarchy", response_model=HierarchyResponse)
def get_hierarchy():
    """
    Returns the full subject -> sub_subject -> topic -> sub_topic
    hierarchy as four flat, ID-linked arrays in a single response,
    so the frontend can fetch it once on page load and filter
    client-side as the user makes selections.
    """

    with get_db_connection() as conn:
        return HierarchyResponse(
            subjects=get_all_subjects(conn),
            sub_subjects=get_all_sub_subjects(conn),
            topics=get_all_topics(conn),
            sub_topics=get_all_sub_topics(conn),
        )