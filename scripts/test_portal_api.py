"""Offline API integration using HTTPX and a fresh local companion_test database."""
import asyncio
import base64
import json
import os
from pathlib import Path
import sys
from unittest.mock import patch
from urllib.parse import urlparse
from uuid import uuid4

import httpx
import psycopg2


async def run():
    dsn = os.environ["COMPANION_TEST_DSN"]
    url = urlparse(dsn)
    if url.hostname != "127.0.0.1" or not url.path.startswith("/companion_test_") or url.query:
        raise RuntimeError("Use a fresh local test database.")
    os.environ.update(DATABASE_URL=dsn, SESSION_SECRET="synthetic-test-only", SKIP_DB_INIT="1",
                      PORTAL_ADMIN_USER_IDS="101", PORTAL_MODERATOR_USER_IDS="102")
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from main import app
    from database.models import _create_tables_postgres

    db = psycopg2.connect(dsn)
    c = db.cursor()
    c.execute("SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'")
    if c.fetchone()[0]:
        raise RuntimeError("Database must be empty.")
    _create_tables_postgres(c)
    for migration in sorted(Path("database/migrations").glob("[0-9][0-9][0-9]_*.sql")):
        c.execute(migration.read_text(encoding="utf8"))
    c.execute("CREATE SCHEMA auth")
    c.execute("CREATE TABLE auth.sessions(id uuid PRIMARY KEY, user_id uuid, created_at timestamptz, not_after timestamptz)")
    providers = {}
    tokens = []
    for uid in [101, 102, 103]:
        sub = str(uuid4())
        c.execute("INSERT INTO users(user_id,name,username,supabase_uid) VALUES (%s,'Fixture',%s,%s)",
                  (uid, "test" + str(uid), sub))
        for _ in range(2 if uid == 103 else 1):
            sid = str(uuid4())
            c.execute("INSERT INTO auth.sessions VALUES (%s,%s,clock_timestamp(),NULL)", (sid,sub))
            claims = json.dumps({"session_id":sid,"sub":sub}).encode()
            token = "fixture." + base64.urlsafe_b64encode(claims).decode() + ".test"
            providers[token] = {"id":sub}
            tokens.append(token)
    c.execute("INSERT INTO subjects(subject_id,name) VALUES(1,'Math')")
    c.execute("INSERT INTO sub_subjects(sub_subject_id,subject_id,name) VALUES(1,1,'Math')")
    c.execute("INSERT INTO topics(topic_id,sub_subject_id,name) VALUES(1,1,'Math')")
    c.execute("INSERT INTO sub_topics(sub_topic_id,topic_id,name) VALUES(1,1,'Math')")
    q = str(uuid4())
    c.execute("""INSERT INTO questions(question_id,subject_id,sub_subject_id,topic_id,sub_topic_id,
        question,question_hash,option_a,option_b,option_c,option_d,correct_answer)
        VALUES(%s,1,1,1,1,'Test',%s,'one','two','three','four','a')""",(q,"1"*64))
    practice = str(uuid4())
    c.execute("INSERT INTO practice_sessions(session_id,user_id) VALUES (%s,103)", (practice,))
    c.execute("INSERT INTO practice_session_questions(session_id,question_id) VALUES (%s,%s)", (practice,q))
    db.commit()

    def client():
        return httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="https://portal.test")
    with patch("routes.auth.verify_supabase_token", side_effect=providers.__getitem__):
        async with client() as admin, client() as mod, client() as first, client() as second:
            assert (await first.get("/api/reports")).status_code == 401
            for browser, token in zip([admin, mod, first], tokens):
                res = await browser.post("/api/auth/session",json={"access_token":token})
                assert res.status_code == 200, res.text
            assert (await first.get("/api/auth/me")).json()["user"]["role"] == "student"
            dashboard = "/api/companion/dashboard?day=2027-03-01"
            initial = await first.get(dashboard)
            assert initial.status_code == 200, initial.text
            headers = {"If-None-Match": initial.headers["etag"]}
            same = await first.get(dashboard, headers=headers)
            assert same.status_code == 304 and not same.content
            from database.companion import create_study_plan
            from database.database import PgConnectionWrapper
            create_study_plan(PgConnectionWrapper(db),103,"Dashboard refresh")
            db.commit()
            changed = await first.get(dashboard, headers=headers)
            assert changed.status_code == 200 and len(changed.json()["plans"]) == 1
            assert changed.headers["etag"] != initial.headers["etag"]
            assert changed.headers["X-Companion-Cache"] == "miss"
            warm = await first.get(dashboard, headers={"If-None-Match":changed.headers["etag"]})
            assert warm.status_code == 304 and warm.headers["X-Companion-Cache"] == "hit"
            from database.companion import create_study_block
            pid = changed.json()["plans"][0]["plan_id"]
            bid = create_study_block(PgConnectionWrapper(db),pid,103,"Review","2027-03-01",540,600,"green",[
                {"mode":"study","title":"Review","start_minute":540,"end_minute":600}
            ])
            c.execute("INSERT INTO study_plan_members(plan_id,user_id,role) VALUES (%s,102,'viewer')",(pid,))
            db.commit()
            updated = await first.get(dashboard, headers={"If-None-Match":changed.headers["etag"]})
            assert updated.status_code == 200 and updated.json()["blocks"][0]["block_id"] == bid
            assert updated.headers["X-Companion-Cache"] == "miss"
            url = f"/api/companion/plans/{pid}/blocks?start_date=2027-03-01&end_date=2027-03-01"
            for browser in (first, mod):
                cold = await browser.get(url)
                assert cold.status_code == 200 and cold.headers["X-Companion-Cache"] == "miss", cold.text
                hit = await browser.get(url)
                assert hit.headers["X-Companion-Cache"] == "hit" and hit.json() == cold.json()
            c.execute("DELETE FROM study_plan_members WHERE plan_id=%s AND user_id=102",(pid,))
            db.commit()
            assert (await mod.get(url, headers={"If-None-Match":hit.headers["etag"]})).status_code == 404
            c.execute("UPDATE study_blocks SET archived_at=now() WHERE block_id=%s",(bid,))
            db.commit()
            refreshed = await first.get(url)
            assert refreshed.headers["X-Companion-Cache"] == "miss" and not refreshed.json()["blocks"]
            payload = {"sessionId":practice, "answers":[{"questionId":q, "selectedAnswer":"b",
                                                       "isCorrect":True, "timeSpentSeconds":7}]}
            assert (await mod.post("/api/practice/submit",json=payload)).status_code == 404
            result = await first.post("/api/practice/submit",json=payload)
            assert result.status_code == 200, result.text
            c.execute("SELECT is_correct FROM practice_answers WHERE session_id=%s", (practice,))
            assert c.fetchone() == (False,)
            assert (await first.get("/api/reports")).status_code == 403
            assert (await first.post("/api/reports",json={"question_id":q,"reason":"Typo"})).status_code == 200
            assert len((await mod.get("/api/reports")).json()) == 1
            assert (await mod.delete("/api/questions/"+q)).status_code == 403
            assert (await admin.delete("/api/questions/"+q)).status_code == 200
            c.execute("SELECT q.is_active,r.status FROM questions q JOIN reported_questions r USING(question_id)")
            assert c.fetchone() == (False,"solved")
            assert (await first.get("/api/auth/active")).status_code == 200
            assert (await second.post("/api/auth/session",json={"access_token":tokens[3]})).status_code == 200
            assert (await first.get(dashboard, headers=headers)).status_code == 401
            old = await first.get("/api/auth/active")
            assert old.status_code == 401 and old.headers["X-Portal-Replaced"] == "1"
            assert (await first.post("/api/auth/session",json={"access_token":tokens[2]})).status_code == 401
            await first.post("/api/auth/logout")
            check = await second.get("/api/auth/active")
            assert check.status_code == 200 and "no-store" in check.headers["cache-control"]
            assert check.headers["x-content-type-options"] == "nosniff"
            await second.post("/api/auth/logout")
            assert (await second.get("/api/auth/active")).status_code == 401
    db.close()
    print("PASS: portal API permissions, atomic report resolution, single device replacement and logout")


if __name__ == "__main__":
    asyncio.run(run())
