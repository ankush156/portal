"""
App entrypoint.

Run locally with:
py -m uvicorn main:app --reload
"""

import os

from fastapi import FastAPI, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from auth import get_optional_user
from database.models import create_tables, seed_guest_user
from routes.attempts import router as attempts_router
from routes.auth import router as auth_router
from routes.bookmarks import router as bookmarks_router
from routes.companion import router as companion_router
from routes.dashboard import router as dashboard_router
from routes.hand_pick import router as hand_pick_router
from routes.mock_tests import router as mock_tests_router
from routes.practice import router as practice_router
from routes.pyq import router as pyq_router
from routes.questions import router as questions_router
from routes.reports import router as reports_router
from routes.revision import router as revision_router
from routes.tests import router as tests_router

app = FastAPI(title="Test Portal API")
app.add_middleware(GZipMiddleware, minimum_size=500)

_SPA_INDEX_PATH = "frontend-react/dist/index.html"
_HAS_SPA = os.path.exists(_SPA_INDEX_PATH)


class CachedStaticFiles(StaticFiles):
    """StaticFiles subclass that attaches Cache-Control headers."""

    def __init__(self, *args, cache_control: str = "public, max-age=3600", **kwargs):
        self.cache_control = cache_control
        super().__init__(*args, **kwargs)

    async def get_response(self, path: str, scope):
        response = await super().get_response(path, scope)
        if response.status_code == 200 and self.cache_control:
            response.headers["Cache-Control"] = self.cache_control
        return response


@app.on_event("startup")
def startup():
    if os.getenv("SKIP_DB_INIT", "").strip() != "1":
        create_tables()
        seed_guest_user()


app.include_router(auth_router)
app.include_router(companion_router)
app.include_router(dashboard_router)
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


def _protected_page(request: Request, file_path: str):
    if not get_optional_user(request):
        return RedirectResponse(url="/login", status_code=302)
    return FileResponse(file_path, headers={"Cache-Control": "no-cache"})


def _spa_or_legacy(request: Request, legacy_path: str):
    if _HAS_SPA:
        return _protected_page(request, _SPA_INDEX_PATH)
    return _protected_page(request, legacy_path)


@app.get("/login")
def serve_login(request: Request):
    is_recovery = request.query_params.get("type") == "recovery" or "code" in request.query_params
    if get_optional_user(request) and not is_recovery:
        return RedirectResponse(url="/", status_code=302)
    return FileResponse("frontend/login/login.html")


@app.get("/")
def serve_home(request: Request):
    return _spa_or_legacy(request, "frontend/home/home.html")


@app.get("/tests/{test_id}")
def serve_test_by_id(test_id: str, request: Request):
    return _protected_page(request, "frontend/test/test.html")


@app.get("/analysis/{attempt_id}")
def serve_analysis(attempt_id: str, request: Request):
    return _protected_page(request, "frontend/analysis/analysis.html")


@app.get("/attempted")
def serve_attempted(request: Request):
    return _spa_or_legacy(request, "frontend/attempted/attempted.html")


@app.get("/bookmarks")
def serve_bookmarks(request: Request):
    return _spa_or_legacy(request, "frontend/bookmarks/bookmarks.html")


@app.get("/revision")
def serve_revision(request: Request):
    return _spa_or_legacy(request, "frontend/revision/revision.html")


@app.get("/practice")
def serve_practice(request: Request):
    return _spa_or_legacy(request, "frontend/practice/practice.html")


@app.get("/practice/session/{session_id}")
def serve_practice_session(session_id: str, request: Request):
    return _protected_page(request, "frontend/practice-session/practice-session.html")


@app.get("/mock-tests")
def serve_mock_tests(request: Request):
    return _spa_or_legacy(request, "frontend/mock_tests/mock_tests.html")


@app.get("/reports")
def serve_reports(request: Request):
    return _protected_page(request, "frontend/reports/reports.html")


@app.get("/hand-pick")
def serve_hand_pick(request: Request):
    return _spa_or_legacy(request, "frontend/hand_pick/hand_pick.html")


@app.get("/hand-pick/{custom_mock_test_id}")
def serve_custom_test_view(custom_mock_test_id: str, request: Request):
    return _protected_page(request, "frontend/hand_pick/custom_test_view.html")


@app.get("/previous-year")
def serve_previous_year(request: Request):
    return _spa_or_legacy(request, "frontend/previous_year/previous_year.html")


@app.get("/profile")
def serve_profile(request: Request):
    return _spa_or_legacy(request, "frontend/home/home.html")


@app.get("/companion")
@app.get("/companion/plan/{plan_id}")
@app.get("/companion/join/{invite_code}")
def serve_companion(request: Request, plan_id: str = None, invite_code: str = None):
    return _spa_or_legacy(request, "frontend/home/home.html")


if os.path.isdir("frontend-react/dist/assets"):
    app.mount(
        "/assets",
        CachedStaticFiles(
            directory="frontend-react/dist/assets",
            cache_control="public, max-age=31536000, immutable",
        ),
        name="react-assets",
    )


app.mount(
    "/static",
    CachedStaticFiles(
        directory="frontend",
        cache_control="public, max-age=3600",
    ),
    name="static",
)
