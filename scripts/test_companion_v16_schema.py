"""Disposable test database only; do not use a production DSN.

Run using an isolated PostgreSQL instance whose DSN is in COMPANION_TEST_DSN.
The script initializes existing Portal schema, applies migration twice, and uses
actual Companion persistence functions. All records are synthetic test data.
"""
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import psycopg2
from database.database import PgConnectionWrapper
from database.models import _create_tables_postgres
from database.companion import (
    create_study_block, get_plan_blocks, get_block_segment_ids, update_study_block,
    delete_study_block, CompanionConflict, get_segment_with_plan,
)

def run(raw, *, require_disposable_name=True):
    conn = PgConnectionWrapper(raw)
    cur = conn.cursor()
    cur.execute("SELECT current_database()")
    # Require explicit test database name; prevents a normal production connection.
    name = cur.fetchone()[0]
    if require_disposable_name:
        assert name.startswith("companion_test"), "Use an empty companion_test* DB"
    cur.execute("SELECT count(*) FROM information_schema.tables WHERE table_schema='public'")
    assert cur.fetchone()[0] == 0, "Test DB must be empty"
    _create_tables_postgres(cur)
    raw.commit()
    cur.execute("INSERT INTO users(user_id,username,name) VALUES(101,'qa-owner','QA owner')")
    cur.execute("INSERT INTO study_plans(plan_id,title,owner_id,invite_code) VALUES('plan1','QA',101,'qa-code')")
    cur.execute("INSERT INTO study_plan_members(plan_id,user_id,role) VALUES('plan1',101,'owner')")
    raw.commit()
    migration = "\n".join(p.read_text() for p in sorted((Path(__file__).resolve().parents[1] / "database/migrations").glob("[0-9][0-9][0-9]_*.sql")))
    for _ in range(2):
        cur.execute(migration)
        raw.commit()
    rows = [
        {"mode":"study","title":"Study","start_minute":900,"end_minute":930},
        {"mode":"mock","title":"Mock","start_minute":930,"end_minute":960,"question_config":{"batches":[]}},
    ]
    bid = create_study_block(conn,'plan1',101,'QA','2026-12-26',900,960,'green',rows)
    raw.commit()
    ids = get_block_segment_ids(conn,bid)
    cur.execute("INSERT INTO study_segment_progress(segment_id,user_id,state,completion_percent) VALUES(%s,101,'partial',50)", (ids[1],))
    raw.commit()
    edited = [
        dict(rows[1],segment_id=ids[1],start_minute=900,end_minute=930,title="Mock edited"),
        dict(rows[0],segment_id=ids[0],start_minute=930,end_minute=960),
    ]
    result = update_study_block(conn,bid,'QA updated','2026-12-26',900,960,'green',edited,expected_version=1)
    raw.commit()
    assert result['segment_ids'] == ids[::-1] and result['version'] == 2
    cur.execute("SELECT completion_percent FROM study_segment_progress WHERE segment_id=%s", (ids[1],))
    assert cur.fetchone()[0] == 50
    for version, payload in [(1, edited), (2, [dict(edited[0],segment_id='foreign'),edited[1]])]:
        try:
            update_study_block(conn,bid,'bad','2026-12-26',900,960,'green',payload,expected_version=version)
            raise AssertionError("Unsafe write accepted")
        except CompanionConflict:
            raw.rollback()
    result = update_study_block(conn,bid,'QA','2026-12-26',900,960,'green',[dict(edited[0],end_minute=960)],expected_version=2)
    raw.commit()
    assert result['segment_ids'] == [ids[1]]
    cur.execute("SELECT archived_at IS NOT NULL FROM study_block_segments WHERE segment_id=%s",(ids[0],))
    assert cur.fetchone()[0] and get_segment_with_plan(conn,ids[0]) is None
    actual = get_plan_blocks(conn,'plan1','2026-12-26','2026-12-26')
    assert len(actual) == 1 and len(actual[0]['segments']) == 1
    delete_study_block(conn,bid)
    raw.commit()
    assert not get_plan_blocks(conn,'plan1','2026-12-26','2026-12-26')
    cur.execute("SELECT completion_percent FROM study_segment_progress WHERE segment_id=%s",(ids[1],))
    assert cur.fetchone()[0] == 50
    print("PASS: migration twice, stable reordered IDs, progress retained, stale and foreign IDs rejected, archived removals/deletion.")

if __name__ == "__main__":
    dsn = os.environ.get("COMPANION_TEST_DSN")
    if not dsn:
        raise SystemExit("Supply COMPANION_TEST_DSN for a fresh disposable companion_test database.")
    with psycopg2.connect(dsn) as raw:
        run(raw)
