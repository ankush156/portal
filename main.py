"""
App entrypoint.

No FastAPI app existed yet in this project, so this scaffolds
the minimum needed to serve the hierarchy endpoint. If you
already have an app defined elsewhere, delete this file and
just add:

    from routes.questions import router as questions_router
    app.include_router(questions_router)

to your existing entrypoint instead.

Run locally with:
py -m uvicorn main:app --reload

Then open http://127.0.0.1:8000/ in the browser - the frontend
is served directly from this same app/port now, so home.js's
fetch("/api/hierarchy") resolves correctly without CORS or a
separate Live Server instance being involved.
"""

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
import uvicorn

from database.models import create_tables, seed_guest_user
from routes.questions import router as questions_router
from routes.tests import router as tests_router
from routes.attempts import router as attempts_router
from routes.bookmarks import router as bookmarks_router
from routes.revision import router as revision_router
from routes.practice import router as practice_router
from routes.mock_tests import router as mock_tests_router
from routes.reports import router as reports_router
from routes.hand_pick import router as hand_pick_router
from routes.pyq import router as pyq_router

app = FastAPI(title="Test Portal API")

@app.on_event("startup")
def startup():
    create_tables()
    seed_guest_user()

app.include_router(questions_router)
app.include_router(tests_router)
app.include_router(attempts_router)
app.include_router(bookmarks_router)
app.include_router(revision_router)
app.include_router(practice_router)
app.include_router(mock_tests_router)
app.include_router(reports_router)
app.include_router(hand_pick_router)
app.include_router(pyq_router)

@app.get("/")
def serve_home():
    return FileResponse("frontend/home/home.html")

@app.get("/tests/{test_id}")
def serve_test_by_id(test_id: str):
    return FileResponse("frontend/test/test.html")

@app.get("/analysis/{attempt_id}")
def serve_analysis(attempt_id: str):
    return FileResponse("frontend/analysis/analysis.html")

@app.get("/attempted")
def serve_attempted():
    return FileResponse("frontend/attempted/attempted.html")

@app.get("/bookmarks")
def serve_bookmarks():
    return FileResponse("frontend/bookmarks/bookmarks.html")

@app.get("/revision")
def serve_revision():
    return FileResponse("frontend/revision/revision.html")

@app.get("/practice")
def serve_practice():
    return FileResponse("frontend/practice/practice.html")

@app.get("/practice/session/{session_id}")
def serve_practice_session(session_id: str):
    return FileResponse("frontend/practice-session/practice-session.html")

@app.get("/mock-tests")
def serve_mock_tests():
    return FileResponse("frontend/mock_tests/mock_tests.html")

@app.get("/reports")
def serve_reports():
    return FileResponse("frontend/reports/reports.html")

@app.get("/hand-pick")
def serve_hand_pick():
    return FileResponse("frontend/hand_pick/hand_pick.html")

@app.get("/hand-pick/{custom_mock_test_id}")
def serve_custom_test_view(custom_mock_test_id: str):
    return FileResponse("frontend/hand_pick/custom_test_view.html")

@app.get("/previous-year")
def serve_previous_year():
    return FileResponse("frontend/previous_year/previous_year.html")


# Serves every static asset (home.css/js, test.css/js) under
# /static, mirroring the frontend/ folder structure exactly:
# frontend/home/home.css -> /static/home/home.css
# frontend/test/test.css -> /static/test/test.css
app.mount(
    "/static",
    StaticFiles(directory="frontend"),
    name="static",
)


if __name__ == "__main__":
    uvicorn.run(
        "main:app",
        host="127.0.0.1",
        port=8000,
        reload=True
    )