"""Companion data checks for an empty, disposable PostgreSQL database."""
import os,sys
from datetime import datetime,timezone
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import psycopg2
from database.database import PgConnectionWrapper
from database.models import _create_tables_postgres
from database import companion as cp

def run(raw, require_disposable_name=True):
    conn=PgConnectionWrapper(raw);c=conn.cursor()
    c.execute("SELECT current_database()");name=c.fetchone()[0]
    if require_disposable_name:assert name.startswith("companion_test")
    c.execute("SELECT count(*) FROM information_schema.tables WHERE table_schema='public'");assert c.fetchone()[0]==0
    _create_tables_postgres(c);raw.commit()

    for migration in sorted((Path(__file__).resolve().parents[1]/"database/migrations").glob("[0-9][0-9][0-9]_*.sql")):
        c.execute(migration.read_text())
    raw.commit()
    c.execute("INSERT INTO users(user_id,username,name) VALUES (101,'qa1','QA1'),(102,'qa2','QA2')")
    plan=cp.create_study_plan(conn,101,"QA Plan",invite_role="admin")
    cp.upsert_plan_member(conn,plan["plan_id"],102,"viewer");raw.commit()
    p1=cp.get_user_plans(conn,101)[0];p2=cp.get_user_plans(conn,102)[0]
    assert p1["invite_code"] and p2["invite_code"] is None
    assert p2["my_role"]=="viewer"
    cp.save_member_preferences(conn,plan["plan_id"],101,True,False);raw.commit()
    assert cp.get_user_plans(conn,101)[0]["show_in_global"] is False
    assert cp.get_user_plans(conn,102)[0]["show_in_global"] is True
    cp.save_member_preferences(conn,plan["plan_id"],101,None,True);raw.commit()
    assert cp.get_user_plans(conn,101)[0]["pinned_at"]
    cp.save_companion_preferences(conn,101,{"density":60},{"type":["Study"]});raw.commit()
    cp.save_companion_preferences(conn,101,{"format":24},None);raw.commit()
    assert cp.get_companion_preferences(conn,101)["calendar_settings"]=={"density":60,"format":24}
    assert cp.get_companion_preferences(conn,102)["calendar_settings"]=={}
    block=cp.create_study_block(conn,plan["plan_id"],101,"Review","2026-12-26",900,960,"green",[
        {"mode":"study","title":"Study","start_minute":900,"end_minute":930,"activity_type":"Revision"},
        {"mode":"break","title":"Break","start_minute":930,"end_minute":960},
    ]);raw.commit()
    sid=cp.get_block_segment_ids(conn,block)[0];seg=cp.get_segment_with_plan(conn,sid)
    active=datetime(2026,12,26,9,45,tzinfo=timezone.utc)
    expired=datetime(2026,12,26,11,tzinfo=timezone.utc)
    assert cp.effective_progress(seg,seg,now=active)["state_code"]=="scheduled"
    assert cp.effective_progress(seg,seg,now=expired)["state_code"]=="partial"
    t=cp.update_segment_progress(conn,seg,101,{"state":"completed"},now=expired);raw.commit()
    assert t["state_code"]=="completed" and t["seconds"]==1800
    rows=cp.get_plan_blocks(conn,plan["plan_id"],"2026-12-26","2026-12-26",101)
    other=cp.get_plan_blocks(conn,plan["plan_id"],"2026-12-26","2026-12-26",102)
    assert rows[0]["segments"][0]["track"]["state_code"]=="completed"
    assert other[0]["segments"][0]["track"]["state_code"]!="completed"
    assert rows[0]["segments"][0]["activity_type"]=="Revision"
    stats=cp.calendar_summary(rows,now=expired);assert stats["planned"]==30 and stats["complete"]==1
    cp.set_segment_lock(conn,sid,101,True);raw.commit()
    try:
        cp.update_segment_progress(conn,seg,101,{"state":"skipped"},now=expired)
        raise AssertionError("Locked activity write allowed")
    except cp.CompanionConflict:raw.rollback()
    cp.set_segment_lock(conn,sid,101,False);raw.commit()
    assert cp.update_segment_progress(conn,seg,101,{"state":"skipped"},now=expired)["state_code"]=="skipped"
    raw.commit()
    print("PASS: private per-user progress, expired partial vs explicit skip, independent pin/preferences, summary, locks, role visibility, activity type.")

if __name__=="__main__":
    if not os.getenv("COMPANION_TEST_DSN"):raise SystemExit("Set COMPANION_TEST_DSN to fresh companion_test database")
    with psycopg2.connect(os.environ["COMPANION_TEST_DSN"]) as raw:run(raw)
