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
from database.staging import validate_staging_environment, apply_staging_migration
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
    validate_staging_environment()
    if os.getenv("SKIP_DB_INIT", "").strip() != "1":
        create_tables()
        apply_staging_migration()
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


def _serve_spa_html():
    return FileResponse(_SPA_INDEX_PATH, headers={"Cache-Control": "no-cache"})


def _protected_spa(request: Request):
    if not get_optional_user(request):
        target="/login?logged_out=1&replaced=1" if getattr(request.state,"displaced",False) else "/login"
        if request.path_params.get("invite_code"):
            from urllib.parse import quote
            target+="#invite="+quote(request.path_params["invite_code"],safe="")
        return RedirectResponse(url=target,status_code=302)
    return _serve_spa_html()


@app.get("/login")
def serve_login(request: Request):
    is_recovery = request.query_params.get("type") == "recovery" or "code" in request.query_params
    if get_optional_user(request) and not is_recovery:
        return RedirectResponse(url="/", status_code=302)
    return _serve_spa_html()


@app.get("/")
@app.get("/tests/setup/{segment}")
@app.get("/tests/{test_id}")
@app.get("/analysis/{attempt_id}")
@app.get("/attempted")
@app.get("/bookmarks")
@app.get("/revision")
@app.get("/practice")
@app.get("/practice/session/{session_id}")
@app.get("/mock-tests")
@app.get("/reports")
@app.get("/hand-pick")
@app.get("/hand-pick/{custom_mock_test_id}")
@app.get("/previous-year/setup/{paper}")
@app.get("/previous-year")
@app.get("/profile")
@app.get("/companion")
@app.get("/companion/global")
@app.get("/companion/analytics")
@app.get("/companion/plan/{plan_id}")
@app.get("/companion/plan/{plan_id}/day")
@app.get("/companion/join/{invite_code}")
def serve_spa_routes(request: Request):
    return _protected_spa(request)


if os.path.isdir("frontend-react/dist/assets"):
    app.mount(
        "/assets",
        CachedStaticFiles(
            directory="frontend-react/dist/assets",
            cache_control="public, max-age=31536000, immutable",
        ),
        name="react-assets",
    )
