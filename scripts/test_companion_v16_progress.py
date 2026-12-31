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
    from contextlib import nullcontext
    from unittest.mock import patch
    from routes import companion as api
    from fastapi import HTTPException
    with patch.object(api,"get_db_connection",side_effect=lambda:nullcontext(conn)):
        api.invite_member(plan["plan_id"],api.InviteMemberRequest(identifier="qa2",role="viewer"),{"user_id":101})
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
    with patch.object(api,"get_db_connection",side_effect=lambda:nullcontext(conn)):
        payload=api.SegmentProgressRequest(state="partial",completion_percent=35,personal_notes="viewer only")
        api.patch_segment_progress(sid,payload,{"user_id":102})
        addition=api.SaveBlockRequest(title="Extra",block_date="2026-12-27",start_minute=600,end_minute=630,
            segments=[dict(mode="study",title="Review",start_minute=600,end_minute=630)])
        for uid,expected in [(102,403),(999,404)]:
            try:
                api.add_block(plan["plan_id"],addition,{"user_id":uid})
                raise AssertionError("Schedule access granted")
            except HTTPException as exc:assert exc.status_code==expected
        try:
            api.patch_segment_progress(sid,payload,{"user_id":999})
            raise AssertionError("Non-member progress write")
        except HTTPException as exc:assert exc.status_code==404
        api.update_member_role(plan["plan_id"],102,api.UpdateMemberRoleRequest(role="editor"),{"user_id":101})
        api.add_block(plan["plan_id"],addition,{"user_id":102})
        api.update_member_role(plan["plan_id"],102,api.UpdateMemberRoleRequest(role="viewer"),{"user_id":101})
    def reload_for(uid):
        return cp.get_plan_blocks(conn,plan["plan_id"],"2026-12-26","2026-12-26",uid)[0]["segments"][0]["track"]
    assert reload_for(102)["personal_notes"]=="viewer only"
    assert not reload_for(101)["personal_notes"] and reload_for(101)["state_code"]=="completed"
    cp.set_segment_lock(conn,sid,101,True);raw.commit()
    try:
        cp.update_segment_progress(conn,seg,101,{"state":"skipped"},now=expired)
        raise AssertionError("Locked activity write allowed")
    except cp.CompanionConflict:raw.rollback()
    cp.set_segment_lock(conn,sid,101,False);raw.commit()
    assert cp.update_segment_progress(conn,seg,101,{"state":"skipped"},now=expired)["state_code"]=="skipped"
    raw.commit()
    from datetime import timedelta
    pid=plan["plan_id"]
    day=(datetime.now(timezone.utc).date()+timedelta(days=5)).isoformat()
    version=cp.get_block_by_id(conn,block)["version"]
    move=api.AgendaRequest(action="Rescheduled",segment_ids=[sid],versions={block:version},block_date=day,start_minute=480)
    with patch.object(api,"get_db_connection",side_effect=lambda:nullcontext(conn)):
        try:
            api.apply_agenda(pid,move,{"user_id":102})
            raise AssertionError("Viewer moved a shared activity")
        except HTTPException as exc:assert exc.status_code==403
        api.apply_agenda(pid,api.AgendaRequest(action="Completed",segment_ids=[sid],versions={}),{"user_id":102})
        assert reload_for(102)["state_code"]=="completed" and reload_for(101)["state_code"]=="skipped"
        change=api.apply_agenda(pid,move,{"user_id":101})
        moved=cp.get_plan_blocks(conn,pid,day,day,102)[0]["segments"][0]
        assert moved["segment_id"]==sid and moved["track"]["personal_notes"]=="viewer only"
        undo=cp.reverse_schedule_change(conn,pid,101,change["change_id"],"undo");raw.commit()
        assert cp.get_segment_with_plan(conn,sid)["block_id"]==block
        cp.reverse_schedule_change(conn,pid,101,undo["change_id"],"redo");raw.commit()
        assert cp.get_segment_with_plan(conn,sid)["block_date"]==day
    verify_calendar_batch(conn, api)


def verify_calendar_batch(conn, api):
    from contextlib import nullcontext
    from unittest.mock import patch
    from time import perf_counter
    from statistics import median

    ids = []
    week = "2027-03-01"
    other = "2027-04-05"
    for n in range(10):
        pid = cp.create_study_plan(conn,101,f"Benchmark {n}")["plan_id"]
        ids.append(pid)
        for date in [week, other]:
            cp.create_study_block(conn,pid,101,"Review",date,540,600,"green",[
                {"mode":"study","title":"Review","start_minute":540,"end_minute":600}
            ])
    conn.commit()

    class CountingConnection:
        is_postgres = True
        count = 0
        def cursor(self, **kwargs):
            cur = conn.cursor(**kwargs)
            def execute(*args):
                self.count += 1
                return cur.execute(*args)
            return type("Cursor", (), {"execute": staticmethod(execute),
                                       "fetchall": staticmethod(cur.fetchall), "close": staticmethod(cur.close)})()

    measured = CountingConnection()
    def measure(fn):
        timing = []
        for _ in range(5):
            measured.count = 0
            start = perf_counter()
            result = fn()
            timing.append((perf_counter()-start)*1000)
        return result, measured.count, round(median(timing), 2)

    original, before, old_ms = measure(lambda: [
        b for pid in ids for b in cp.get_plan_blocks(measured,pid,week,week,101)])
    batch, after, new_ms = measure(lambda: cp.get_calendar_blocks(measured,ids,week,week,101))
    summary, lean, lean_ms = measure(lambda: cp.get_calendar_blocks(measured,ids,week,week,101,summary_only=True))
    assert {b["block_id"]:b for b in original} == {b["block_id"]:b for b in batch}
    assert cp.calendar_summary(original) == cp.calendar_summary(summary)
    assert (before,after,lean)==(40,4,3)
    import subprocess
    import sys
    from collections import OrderedDict
    from database.companion_cache import calendar_read
    from types import SimpleNamespace
    request = SimpleNamespace(state=SimpleNamespace())
    def read_range(expected, uid=101):
        rows = calendar_read(request, conn, ids, week, week, uid)
        assert request.state.companion_cache == expected, request.state.companion_cache
        return rows

    cold = read_range("miss")
    cold[0]["segments"][0]["title"] = "local mutation"
    assert read_range("hit") == batch
    with patch("database.companion_cache.get_calendar_blocks",side_effect=AssertionError("unexpected reload")):
        _, _, warm_ms = measure(lambda: read_range("hit"))
        print(f"10 plans calendar median ms: batched {new_ms}, cached {warm_ms}")
    read_range("miss", 102)
    with psycopg2.connect(os.environ["COMPANION_TEST_DSN"]) as writer:
        with writer.cursor() as cur:
            sid = batch[0]["segments"][0]["segment_id"]
            sql = "UPDATE study_block_segments SET title='Revised' WHERE segment_id=%s"
            cur.execute(sql,(sid,))
            assert read_range("hit") == batch
            writer.rollback()
            assert read_range("hit") == batch
            # A second process commits without touching this worker's cache.
            subprocess.run([sys.executable, "-c", """
import os, sys, psycopg2
with psycopg2.connect(os.environ["COMPANION_TEST_DSN"]) as db:
    db.cursor().execute(sys.argv[1], (sys.argv[2],))
""", sql, str(sid)], check=True)
            assert any(b["segments"][0]["title"]=="Revised" for b in read_range("miss"))
            read_range("hit")
            cur.execute("UPDATE study_blocks SET block_date=%s WHERE block_id=%s",
                        ("2027-03-03",batch[0]["block_id"]))
            writer.commit()
            assert len(read_range("miss")) == 9
            cur.execute("UPDATE study_blocks SET block_date=%s WHERE block_id=%s",
                        (week,batch[0]["block_id"]))
            writer.commit()
            assert len(read_range("miss")) == 10
    with patch("database.companion_cache._TTL",0), patch("database.companion_cache._entries",OrderedDict()):
        read_range("miss")
        read_range("miss")
    assert len(cp.get_calendar_blocks(conn,ids,week,week,101,extra_day=other)) == 20
    assert not cp.get_calendar_blocks(conn,[],week,week,101)
    with patch.object(api,"get_db_connection",side_effect=lambda:nullcontext(conn)), patch.object(
            api,"_now_in_tz",return_value=datetime.fromisoformat(week)):
        day = datetime.fromisoformat(other).date()
        result = api.companion_dashboard(day,{"user_id":101})
        assert len([b for b in result["blocks"] if b["plan_id"] in ids]) == 10
        assert all(p["week_summary"]["count"]==1 for p in result["plans"] if p["plan_id"] in ids)
        visible = api.global_calendar(day,day,{"user_id":102})
        assert not set(ids).intersection(visible["visible_plan_ids"])
        stats = api.companion_analytics(day,day,None,{"user_id":101})
        assert stats["summary"]["count"] == 10
        from fastapi import HTTPException
        sample = original[0]
        try:
            api.remove_block(sample["block_id"],"one",{"user_id":101},sample["version"]+1)
        except HTTPException as exc:
            assert exc.status_code == 409
        else:
            raise AssertionError("A stale delete should be rejected")
        assert cp.get_block_by_id(conn,sample["block_id"])
        api.remove_block(sample["block_id"],"one",{"user_id":101},sample["version"])
        assert not cp.get_plan_blocks(conn,sample["plan_id"],week,week,101)
    print(f"10 plans, SQL statements / median ms: per plan {before}/{old_ms}, batched {after}/{new_ms}, summary {lean}/{lean_ms}")
    print("PASS: agenda progress, permission checks, split, stable identity, undo and redo")
    print("PASS: private per-user progress, expired partial vs explicit skip, independent pin/preferences, summary, locks, role visibility, activity type.")

if __name__=="__main__":
    if not os.getenv("COMPANION_TEST_DSN"):raise SystemExit("Set COMPANION_TEST_DSN to fresh companion_test database")
    with psycopg2.connect(os.environ["COMPANION_TEST_DSN"]) as raw:run(raw)
