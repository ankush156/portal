"""Disposable PostgreSQL test: repeat rules, backlog, and version-checked undo/redo."""
import os,sys
from datetime import datetime,timezone
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import psycopg2
from database.database import PgConnectionWrapper
from database.models import _create_tables_postgres
from database import companion as cp

def run(raw,require_disposable_name=True):
    conn=PgConnectionWrapper(raw);c=conn.cursor()
    c.execute("SELECT current_database()");name=c.fetchone()[0]
    if require_disposable_name:assert name.startswith("companion_test")
    c.execute("SELECT count(*) FROM information_schema.tables WHERE table_schema='public'");assert c.fetchone()[0]==0
    _create_tables_postgres(c);raw.commit()

    for migration in sorted((Path(__file__).resolve().parents[1]/"database/migrations").glob("[0-9][0-9][0-9]_*.sql")):
        c.execute(migration.read_text())
    raw.commit()
    c.execute("INSERT INTO users(user_id,username,name) VALUES (101,'qa1','QA1')")
    plan=cp.create_study_plan(conn,101,"QA Plan");pid=plan["plan_id"];raw.commit()
    assert cp.expand_recurrence("2026-01-31",{"mode":"month","end":"count","count":3})==["2026-01-31","2026-02-28","2026-03-31"]
    assert cp.expand_recurrence("2026-12-26",{"mode":"day","end":"count","count":3})==["2026-12-26","2026-12-27","2026-12-28"]
    assert cp.expand_recurrence("2026-12-26",{"mode":"week","days":[1,6],"end":"count","count":3})==["2026-12-26","2026-12-28","2027-01-02"]
    segments=[{"mode":"study","title":"Study","start_minute":900,"end_minute":960}]
    series=cp.create_block_series(conn,pid,101,"Repeated","2026-12-26",900,960,"green",segments,{"mode":"day","end":"count","count":3})
    raw.commit();assert len(series["block_ids"])==3
    first=series["block_ids"][0];sid=cp.get_block_segment_ids(conn,first)[0]
    ids=series["block_ids"];before=cp.snapshot_blocks(conn,ids)
    cp.edit_series_scope(conn,first,"all",101,"Updated","2026-12-26",905,965,"blue",[dict(segments[0],segment_id=sid,start_minute=905,end_minute=965)],1,True)
    after=cp.snapshot_blocks(conn,ids);log=cp.record_schedule_change(conn,pid,101,"series",before,after);raw.commit()
    assert cp.get_block_segment_ids(conn,first)[0]==sid
    assert cp.get_block_by_id(conn,first)["title"]=="Updated"
    undo=cp.reverse_schedule_change(conn,pid,101,log,"undo");raw.commit()
    assert cp.get_block_by_id(conn,first)["title"]=="Repeated"
    redo=cp.reverse_schedule_change(conn,pid,101,undo["change_id"],"redo");raw.commit()
    assert cp.get_block_by_id(conn,first)["title"]=="Updated"
    try:cp.reverse_schedule_change(conn,pid,101,log,"undo");raise AssertionError("stale undo accepted")
    except cp.CompanionConflict:raw.rollback()
    segment=cp.get_segment_with_plan(conn,sid)
    cp.update_segment_progress(conn,segment,101,{"state":"partial","completion_percent":30});raw.commit()
    item=cp.create_backlog(conn,pid,101,source=segment);raw.commit()
    item2=cp.create_backlog(conn,pid,101,source=segment);raw.commit()
    assert item["backlog_id"]==item2["backlog_id"]
    result=cp.schedule_backlog(conn,pid,101,item["backlog_id"],"2026-12-29",900);raw.commit()
    assert result["segment_id"]!=sid
    assert cp.get_backlog(conn,pid,101)[0]["backlog_status"]=="rescheduled"
    assert cp.get_segment_with_plan(conn,sid) is not None
    before={"blocks":[],"backlog":[{"backlog_id":item["backlog_id"],"backlog_status":"pending","rescheduled_segment_id":None}]}
    after=cp.snapshot_blocks(conn,[result["block_id"]]);after["backlog"]=[{"backlog_id":item["backlog_id"],"backlog_status":"rescheduled","rescheduled_segment_id":result["segment_id"]}]
    cid=cp.record_schedule_change(conn,pid,101,"reschedule",before,after);raw.commit()
    undo_backlog=cp.reverse_schedule_change(conn,pid,101,cid,"undo");raw.commit()
    assert cp.get_backlog(conn,pid,101)[0]["backlog_status"]=="pending"
    assert cp.get_block_by_id(conn,result["block_id"]) is None
    cp.reverse_schedule_change(conn,pid,101,undo_backlog["change_id"],"redo");raw.commit()
    assert cp.get_backlog(conn,pid,101)[0]["backlog_status"]=="rescheduled" and cp.get_block_by_id(conn,result["block_id"])
    print("PASS: daily, weekly and month-end repeat expansion; stable series IDs; undo/redo with stale detection; backlog dedup and linked reschedule.")

if __name__=="__main__":
    if not os.getenv("COMPANION_TEST_DSN"):raise SystemExit("Set COMPANION_TEST_DSN to fresh companion_test DB")
    with psycopg2.connect(os.environ["COMPANION_TEST_DSN"]) as raw:run(raw)
