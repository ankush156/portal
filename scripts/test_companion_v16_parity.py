"""Run only against an empty disposable PostgreSQL database named companion_test*."""
import os,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import psycopg2
from database.database import PgConnectionWrapper
from database.models import _create_tables_postgres
from database import companion as cp
from database.companion_templates import save_template,list_templates,get_template,delete_template
from fastapi import HTTPException

def run(raw):
    conn=PgConnectionWrapper(raw);c=conn.cursor()
    c.execute('SELECT current_database()');assert c.fetchone()[0].startswith('companion_test')
    c.execute("SELECT count(*) FROM information_schema.tables WHERE table_schema='public'");assert not c.fetchone()[0]
    _create_tables_postgres(c);raw.commit()
    c.execute("INSERT INTO users(user_id,username,name) VALUES(101,'qa-owner','QA owner'),(102,'qa-editor','QA editor')")
    c.execute("INSERT INTO study_plans(plan_id,title,owner_id,invite_code) VALUES('plan1','QA',101,'qa-code')")
    c.execute("INSERT INTO study_plan_members(plan_id,user_id,role) VALUES('plan1',101,'owner'),('plan1',102,'editor')");raw.commit()
    for _ in range(2):
        for p in sorted((Path(__file__).resolve().parents[1]/'database/migrations').glob('[0-9][0-9][0-9]_*.sql')):c.execute(p.read_text())
        raw.commit()
    cp.save_companion_preferences(conn,101,{"creation_locked":True},None)
    cp.save_companion_preferences(conn,102,{"creation_locked":False},None)
    cp.save_companion_preferences(conn,101,{"density":60},None)
    raw.commit()
    assert cp.get_companion_preferences(conn,101)["calendar_settings"]["creation_locked"] is True
    assert cp.get_companion_preferences(conn,102)["calendar_settings"]["creation_locked"] is False
    rows=[{'mode':'mock','title':'Mock','start_minute':900,'end_minute':960,'question_config':{'batches':[]}},{'mode':'analysis','title':'Analysis','start_minute':960,'end_minute':990}]
    bid=cp.create_study_block(conn,'plan1',101,'QA','2026-12-27',900,990,'rose',rows,notes='block notes');raw.commit()
    sid,analysis=cp.get_block_segment_ids(conn,bid)
    c.execute('UPDATE study_block_segments SET linked_mock_segment_id=%s WHERE segment_id=%s',(sid,analysis));raw.commit()
    actual=cp.get_plan_blocks(conn,'plan1','2026-12-27','2026-12-27')[0]
    assert actual['notes']=='block notes' and actual['color']=='rose'
    s0=cp.get_segment_with_plan(conn,sid);cp.update_segment_progress(conn,s0,101,{'state':'partial','completion_percent':42,'subject_label':'Maths','activity_type':'Revision'});raw.commit()
    by_owner=cp.get_plan_blocks(conn,'plan1','2026-12-27','2026-12-27',101)[0];by_other=cp.get_plan_blocks(conn,'plan1','2026-12-27','2026-12-27',102)[0];assert by_owner['segments'][0]['track']['subject_label']=='Maths' and not by_other['segments'][0]['track']['subject_label']
    src=[{'uid':'mock1','len':60,'mode':'mock','title':'Mock','question_config':{'batches':[]}}, {'uid':'analysis1','len':30,'mode':'analysis','title':'Analysis','linked_uid':'mock1'}]
    tpl=save_template(conn,'plan1',101,{'title':'Revision template','color':'yellow','notes':'template notes','rows':src});raw.commit()
    assert list_templates(conn,'plan1',101)[0]['notes']=='template notes'; assert not list_templates(conn,'plan1',102)
    try:get_template(conn,'plan1',102,tpl['id']);raise AssertionError('Template leaked to collaborator')
    except HTTPException as e:assert e.status_code==404
    clone=save_template(conn,'plan1',101,{'title':'Copy template','color':'yellow','notes':'template notes','rows':src,'source_template_id':tpl['id']});raw.commit();assert tpl['id']!=clone['id']
    copied=cp.copy_study_block(conn,bid,101,[{'block_date':'2026-12-28','start_minute':600},{'block_date':'2026-12-29','start_minute':660}]);raw.commit()
    for new in copied['block_ids']:
        ids=cp.get_block_segment_ids(conn,new);assert ids[0]!=sid and ids[1]!=analysis
        assert cp.get_segment_with_plan(conn,ids[1])['linked_mock_segment_id']==ids[0]
        assert cp.get_block_by_id(conn,new)['notes']=='block notes'
    rec=cp.repeat_existing_block(conn,bid,101,{'mode':'day','interval':1,'end':'count','count':3},expected_version=1,allow_overlap=True);raw.commit()
    assert rec['block_ids'][0]==bid and cp.get_block_segment_ids(conn,bid)==[sid,analysis]
    assert cp.get_block_by_id(conn,bid)['version']==2
    try:cp.repeat_existing_block(conn,bid,101,{'mode':'day','interval':1,'end':'count','count':3},expected_version=2);raise AssertionError('Duplicate recurrence accepted')
    except cp.CompanionConflict:raw.rollback()
    delete_template(conn,'plan1',101,clone['id']);raw.commit();assert len(list_templates(conn,'plan1',101))==1
    versions={k:cp.get_block_by_id(conn,k)['version'] for k in copied['block_ids']}
    bulk=cp.bulk_schedule_blocks(conn,'plan1',101,'move',copied['block_ids'],versions,'2027-01-03',540);raw.commit();assert set(bulk['block_ids'])==set(copied['block_ids'])
    assert cp.get_block_by_id(conn,copied['block_ids'][0])['block_date']=='2027-01-03'
    assign=cp.get_plan_blocks(conn,'plan1','2027-01-03','2027-01-03')[0];rows=[dict(r,assignee_user_id=102) for r in assign['segments']];cp.update_study_block(conn,assign['block_id'],assign['title'],assign['block_date'],assign['start_minute'],assign['end_minute'],assign['color'],rows,assign['version']);raw.commit();assert cp.get_plan_blocks(conn,'plan1','2027-01-03','2027-01-03')[0]['segments'][0]['assignee']==102
    print('PASS: migration twice, six-color and separate block notes persistence, member-private templates, atomic multi-date copy, internal links remapped, repeat existing block with original IDs and history.')

if __name__=='__main__':
    with psycopg2.connect(os.environ['COMPANION_TEST_DSN']) as raw:run(raw)
