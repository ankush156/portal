"""Browser smoke test against the built React app with isolated synthetic API fixtures.
No live database, credentials, or external URLs are used.
Run with COMPANION_REACT_BUILD pointing at the Vite output.
"""
import json, mimetypes, os
from datetime import datetime,timedelta,timezone
from pathlib import Path
from playwright.sync_api import sync_playwright
build=Path(os.environ["COMPANION_REACT_BUILD"])
now=datetime.now(timezone.utc)
day=now.strftime("%Y-%m-%d")
local=datetime.now()
day=local.strftime("%Y-%m-%d")
plan={"plan_id":"p1","title":"SSC Study","my_role":"viewer","timezone":"Asia/Kolkata","members":[],"block_count":2,"show_in_global":True,"pinned_at":None,
      "week_summary":{"complete":1,"due":2,"percent":50,"actual":30,"planned":120}}
study={"segment_id":"s1","mode":"study","title":"Grammar","start_minute":0,"end_minute":60,"track":{"state":"Partial","state_code":"partial","percent":25},"notes":"Revise notes"}
mock={"segment_id":"s2","mode":"mock","title":"Sectional mock","start_minute":60,"end_minute":120,"track":{"state":"Scheduled","state_code":"scheduled","percent":0},
      "mock_test_id":"m1","question_config":{"batches":[{"id":"b1","kind":"existing","mock_test_id":"m1","count":1,"label":"Batch 1"}],"positive":3,"negative":1}}
block={"block_id":"block1","plan_id":"p1","plan_title":"SSC Study","my_role":"viewer","title":"Morning Block","block_date":day,"start_minute":0,"end_minute":120,
       "timezone":"Asia/Kolkata","color":"green","version":1,"segments":[study,mock]}
question={"questionId":"q1","question":"2 + 2?","optionA":"4","optionB":"3","optionC":"2","optionD":"5","correctAnswer":"","questionType":"standard"}
run={"runId":"r1","status":"in_progress","attemptId":None,"startedAt":now.isoformat(),"expiresAt":(now+timedelta(minutes=10)).isoformat(),"serverNow":now.isoformat(),"durationSeconds":600,"currentIndex":0,"answersDraft":{},"positive":3,"negative":1,"maxScore":3,"segmentId":"s2","planId":"p1","returnPath":"/companion"}
calls=[]
def response(route):
    req=route.request; path=req.url.split("portal.test",1)[-1].split("?")[0]
    if not path.startswith("/api/"):
        p=build/path.lstrip("/")
        if not p.is_file():p=build/"index.html"
        route.fulfill(status=200,body=p.read_bytes(),content_type=mimetypes.guess_type(p)[0] or "application/octet-stream");return
    data={}
    payload=req.post_data_json if req.post_data else None
    calls.append((req.method,path,payload))
    if path.endswith('/members/102') and req.method=='PATCH':
        plan['members'][0]['role']=payload['role']
        data={'members':plan['members']}
    elif path.endswith('/members'):data={'members':plan['members'],'invite_code':'example-invite'}
    elif path=="/api/auth/config":data={"supabaseUrl":"http://portal.test/api/fake","supabaseAnonKey":"fake"}
    elif path=="/api/fake/auth/v1/token":data={"access_token":"fake.login.token","refresh_token":"sample","expires_in":3600,"token_type":"bearer","user":{"id":"qa"}}
    elif path=="/api/auth/session":data={"user":{"user_id":101},"resume":"/tests/std1?attemptNo=1"}
    elif path=="/api/auth/checkpoint" and req.method=="GET":
        data={"checkpoint":next(body for method,url,body in reversed(calls) if method=="PUT" and url==path and body["path"].startswith("/tests/std1")),"elapsed":12}
    elif path=="/api/companion/join/example-invite":data={"plan":{"plan_id":"p1"}}
    elif path=="/api/companion/dashboard":data={"plans":[plan],"blocks":[block],"day":day,"preferences":{}}
    elif path=="/api/companion/plans":data={"plans":[plan],"mock_tests":[{"mock_test_id":"m1","mock_name":"Paper","subject_name":"Math","category":"Mocks","total_questions":1}]}
    elif path=="/api/companion/global" or path=="/api/companion/plans/p1/blocks":data={"blocks":[block],"plans":[plan],"role":plan["my_role"],"timezone":"Asia/Kolkata","busy_blocks":[],"tasks":[]}
    elif path=="/api/companion/preferences":data={"calendar_settings":{"density":60},"calendar_filters":{}}
    elif path=="/api/companion/blocks/block1":data={"block":block}
    elif path=="/api/companion/plans/p1/templates":data={"templates":[]}
    elif path=="/api/companion/segments/s1/progress":data={"track":study["track"]}
    elif path=="/api/auth/me":data={"user":{"user_id":101,"name":"QA","username":"qa"}}
    elif path=="/api/practice/sessions":data={"sessions":[]}
    elif path=="/api/practice/generate":data={"sessionId":"pqa","questions":[question]}
    elif path=="/api/hierarchy":data={"subjects":[{"subjectId":1,"name":"English"}],"subSubjects":[],"topics":[],"subTopics":[]}
    elif path=="/api/companion/segments/s2/mock-setup":
        data={"title":"Shared mock","durationSeconds":600,"parts":[{"name":"Full mock","count":1,"marks":3}],"schemes":[[3,1]]}
    elif path=="/api/companion/segments/s2/start-mock":data={"test_id":"t1","companion":run}
    elif path=="/api/tests/t1":data={"testId":"t1","testName":"Sectional mock","nextAttemptNo":1,"isMockTest":True,"questions":[question],"companion":run}
    elif path=="/api/companion/runs/r1/draft":data=run
    elif path=="/api/bookmarks":data={"bookmarks":[]}
    elif path=="/api/companion/plans/p1/preferences":data={"pinned":True}
    elif path=="/api/companion/analytics":data={"summary":{"planned":120,"actual":30,"complete":1,"due":2,"percent":50,"partial":1,"skipped":0,"inprogress":0,"mocks":0,"days":[{"date":day,"planned":120,"actual":30}],"modes":[{"mode":"study","planned":60,"actual":30,"activities":1,"complete":0}],"scores":[]}}
    elif path=="/api/attempts/a1":data={"attemptId":"a1","testId":"t1","userId":101,"startedAt":now.isoformat(),"timeTaken":20,"score":3,"correctCount":1,"incorrectCount":0,"unansweredCount":0,"totalQuestions":1,"accuracy":100,"completionRate":100,"answers":[{"questionId":"q1","selectedAnswer":"a","isCorrect":True,"wasMarkedReview":False,"isWatchOut":False,"timeSpentSeconds":20}],"companion":{**run,"status":"submitted","attemptId":"a1"}}
    elif path=="/api/tests/t1/attempts":data={"testId":"t1","attempts":[]}
    elif path=="/api/tests/std1":data={"testId":"std1","testName":"Standard test","nextAttemptNo":1,"isMockTest":True,"questions":[{**question,"correctAnswer":"e","optionsJson":[dict(id=k,text=k) for k in "abcde"]}]}
    elif path=="/api/tests/std1/attempts":data={"testId":"std1","attempts":[]}
    elif path=="/api/attempts/std-a":data={"attemptId":"std-a","testId":"std1","userId":101,"startedAt":now.isoformat(),"timeTaken":20,"score":2,"correctCount":1,"incorrectCount":0,"unansweredCount":0,"totalQuestions":1,"accuracy":100,"completionRate":100,"answers":[{"questionId":"q1","selectedAnswer":"e","isCorrect":True,"wasMarkedReview":False,"isWatchOut":False,"timeSpentSeconds":20}]}
    if path=="/api/user/attempts":
        data={"attempts":[dict(attemptId="a1",testId="t1",startedAt=now.isoformat(),totalQuestions=1,timeTaken=20,score=3,accuracy=100,correctCount=1,incorrectCount=0,unansweredCount=0,mockName="Shared mock",companionAttemptNo=1,companionSegmentId="s2",planTitle="SSC Study",maxMarks=3)]}
    if path=="/api/mock-tests" and req.method=="GET":
        data=dict(collections=[dict(id=str(i),username=u,role=r,subject_name="English") for i,(u,r) in enumerate([("one","owner"),("two","admin"),("three","member")])],
                  mock_tests=[dict(collection_id=str(i),mock_test_id=str(i),mock_name="Paper "+str(i),subject_name="English",category="Grammar",total_questions=4) for i in range(3)])
    if path.startswith("/api/mock-collections/"):
        data=dict(role="member" if path.endswith("/2") else "owner",me=1,links=[],requests=[dict(user_id=9,username="nisha")],
                  members=[dict(user_id=i+1,username=u,role=r) for i,(u,r) in enumerate([("one","owner"),("two","admin"),("three","member")])])
        if req.method=="POST":data=dict(token="demo",expires_at=(now+timedelta(hours=12)).isoformat())
    if path=="/api/mock-invite":
        data=dict(status="pending" if payload["accept"] else "approval",subject_name="English",username="one")
    if path=="/api/attempts/a1":
        data["companion"]["members"]=[
            dict(name="Ankush",mine=True,answers={"q1":"a"},correct=1,wrong=0,skipped=0,score=3,max=3,total=1,accuracy=100,seconds=20),
            dict(name="Priya",mine=False,answers={"q1":None},correct=0,wrong=0,skipped=1,score=0,max=3,total=1,accuracy=0,seconds=21)]
    route.fulfill(status=200,json=data)

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv("COMPANION_CHROMIUM","/usr/bin/chromium"),headless=True,args=["--no-sandbox"])
    page=browser.new_page(viewport={"width":1440,"height":900},timezone_id="Asia/Kolkata")
    errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
    page.route("http://portal.test/**",response)
    page.add_init_script("Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>window.testClip=t}})")
    page.set_default_timeout(10000)
    page.goto("http://portal.test/mock-tests#mockInvite=demo")
    page.get_by_role("button",name="Request access",exact=True).click()
    page.get_by_text("Request sent.",exact=False).wait_for()
    page.keyboard.press("Escape")
    page.locator(".ma-edit").first.click()
    page.get_by_text("Approve",exact=True).wait_for()
    assert page.locator(".mock-access").bounding_box()["width"]==420
    page.get_by_text("Copy link",exact=True).first.click()
    page.get_by_text("Link copied.",exact=True).wait_for()
    assert page.evaluate("window.testClip").endswith("#mockInvite=demo")
    page.get_by_label("Role for three").select_option("admin")
    page.locator(".mock-access select:enabled").first.wait_for()
    page.keyboard.press("Escape")
    page.locator(".ma-edit").last.click()
    page.get_by_text("Leave collection",exact=True).wait_for()
    assert page.locator(".ma-copy,.btn-del").count()==0
    page.keyboard.press("Escape")
    page.locator(".ma-tile .subj-tile").nth(1).click()
    assert page.locator(".mock-card").count()==1
    page.get_by_text("+ Add Mock Test",exact=True).click()
    assert page.locator(".ma-target select").input_value()=="1"
    def mockfile(name):
        return {"name":name+".json","mimeType":"application/json","buffer":json.dumps(dict(mock_name=name,subject="English",category="Grammar",questions=[dict(question="test "+key,correct_answer=key,options_json=[dict(id=k,text=k) for k in ids]) for key,ids in [("a","abcd"),("e","abcde")]])).encode()}
    page.locator("input[type=file]").set_input_files([mockfile("One"),mockfile("Two"),mockfile("One"),dict(name='bad.json',mimeType='application/json',buffer=b'!')])
    page.get_by_text("Duplicate mock",exact=True).wait_for()
    page.get_by_text("Invalid JSON",exact=True).wait_for()
    page.get_by_text("Import 2 mocks",exact=True).evaluate("(b)=>{b.click();b.click()}")
    page.get_by_text("2 imported",exact=False).wait_for()
    assert len([1 for method,path,_ in calls if method=='POST' and path=='/api/mock-tests'])==2
    page.get_by_text("Paste JSON",exact=True).click()
    page.locator(".panel-textarea").fill(mockfile("Three")["buffer"].decode())
    page.get_by_text("✓ Save Mock Test",exact=True).click()
    page.locator(".upload-panel").wait_for(state="hidden")
    page.goto("http://portal.test/companion")
    page.get_by_text("Today's Plan",exact=True).wait_for()
    page.get_by_text("Grammar",exact=True).click()
    page.get_by_role("button",name="Partially completed",exact=True).click()
    page.get_by_role("button",name="Edit progress",exact=True).click()
    assert any(x[1]=="/api/companion/segments/s1/progress" and x[2]["state"]=="partial" for x in calls)
    page.get_by_role("slider",name="Completion percentage").wait_for()
    page.get_by_role("button",name="Save changes").click()
    page.get_by_text("Sectional mock",exact=True).click()
    page.get_by_role("button",name="Start mock",exact=True).click()
    page.get_by_text("Begin Test",exact=True).evaluate("(b)=>{b.click();b.click()}")
    page.wait_for_url("**/tests/t1**")
    assert sum(path.endswith("/start-mock") for _,path,_ in calls)==1
    page.get_by_text("TIME LEFT",exact=True).wait_for()
    assert page.get_by_text("Quiz",exact=True).count()==0
    save=page.get_by_text("Save & return to Companion",exact=True)
    submit=page.get_by_text("Submit Test",exact=True)
    assert save.bounding_box()["y"]<submit.bounding_box()["y"]
    assert abs(save.bounding_box()["width"]-submit.bounding_box()["width"])<1
    page.route("**/api/companion/runs/r1/draft",lambda r:r.abort())
    page.get_by_text("4",exact=True).first.click()
    page.get_by_text("Answers not synced.",exact=False).wait_for(timeout=5000)
    page.unroute("**/api/companion/runs/r1/draft")
    page.evaluate("window.dispatchEvent(new Event('online'))")
    page.wait_for_timeout(350)
    assert any(x[1]=="/api/companion/runs/r1/draft" and x[2] and x[2]["answers"][0]["selected_answer"]=="a" for x in calls),calls
    page.get_by_text("Save & return to Companion").click()
    page.wait_for_url("**/companion")
    assert any(path.endswith("/draft") and data.get("release") for _,path,data in calls)
    page.get_by_role("button",name="Open calendar →",exact=True).first.click()
    page.wait_for_url("**/global")
    page.get_by_text("Global Calendar",exact=True).first.wait_for()
    page.get_by_role("button",name="Calendar Settings").click()
    page.get_by_text("Display density",exact=True).wait_for()
    page.get_by_role("button",name="Apply",exact=True).click()
    page.goto("http://portal.test/companion/plan/p1")
    page.locator(".gcal-event-block").first.wait_for()
    page.locator(".gcal-event-block").first.click()
    page.get_by_text("Block overview",exact=True).wait_for()
    assert not page.get_by_role("button",name="Edit",exact=True).count()
    assert not page.locator(".grid-resize").count()
    plan["my_role"]=block["my_role"]="owner"
    page.reload()
    page.locator(".gcal-event-block").first.click()
    page.get_by_role("button",name="Edit",exact=True).last.click()
    page.get_by_text("Edit Study Block",exact=True).last.wait_for()
    title=page.get_by_placeholder("Study block title")
    title.fill("Draft retained")
    page.get_by_title("Collapse panel").click()
    page.get_by_title("Restore panel").click()
    assert title.input_value()=="Draft retained"
    page.reload()
    page.locator(".gcal-event-block").first.click()
    page.get_by_role("button",name="Edit",exact=True).last.click()
    title.wait_for()
    assert title.input_value()=="Draft retained", "Refresh lost a draft"
    page.once("dialog",lambda dialog:dialog.accept())
    page.get_by_title("Close editor").click()
    page.locator(".gcal-event-block").first.click()
    page.get_by_role("button",name="Edit",exact=True).last.click()
    title.wait_for()
    assert title.input_value()==block["title"], "Discarded draft came back"
    run.update(status="submitted", attemptId="a1")
    mock["mock_run"]={"status":"submitted","attempt_id":"a1","test_id":"t1","result":{"score":3,"max_score":3,"correct":1,"wrong":0,"skipped":0,"total":1,"accuracy":100}}
    question["correctAnswer"]="a"
    page.goto("http://portal.test/companion")
    page.get_by_text("Sectional mock",exact=True).wait_for()
    if not page.locator(".cp-result-actions").count():
        page.get_by_text("Sectional mock",exact=True).click()
    page.locator(".cp-result-actions").get_by_text("Solution",exact=True).click()
    page.wait_for_url("**/tests/t1?mode=analysis&attemptId=a1")
    page.locator(".option-btn.correct-show .plan-face").wait_for()
    page.goto("http://portal.test/companion")
    page.get_by_text("Sectional mock",exact=True).wait_for()
    if not page.locator(".cp-result-actions").count():
        page.get_by_text("Sectional mock",exact=True).click()
    page.locator(".cp-result-actions").get_by_text("Analysis",exact=True).click()
    page.wait_for_url("**/analysis/a1")
    page.get_by_text("Plan comparison",exact=True).wait_for()
    page.goto("http://portal.test/companion/analytics?start="+day+"&end="+day)
    page.get_by_text("Activities",exact=True).last.wait_for()
    page.get_by_text("Planned vs. actual study time",exact=True).wait_for()
    page.goto("http://portal.test/analysis/a1")
    page.get_by_text("Performance Analysis",exact=True).last.wait_for()
    page.get_by_text("Correct Answers (+3 each)",exact=True).wait_for()
    page.goto("http://portal.test/tests/std1")
    page.get_by_text("Begin Test",exact=True).click()
    page.get_by_text("Quiz",exact=True).wait_for()
    assert page.get_by_text("Save & return to Companion",exact=True).count()==0
    assert page.get_by_text("TIME LEFT",exact=True).count()==0
    page.locator(".option-btn").nth(4).click(timeout=4500)
    page.wait_for_timeout(400)
    assert any(method=="PUT" and url=="/api/auth/checkpoint" and body["userAnswers"]==["e"] for method,url,body in calls)
    def fake_login(suffix):
        page.goto("http://portal.test/login"+suffix)
        page.locator("#signin-email").fill("qa@example.com")
        page.locator("#signin-password").fill("synthetic-qa-only")
        page.locator(".login-primary-btn").first.click()
    fake_login("")
    page.wait_for_url("**/tests/std1?attemptNo=1")
    page.locator(".option-btn.selected").first.wait_for()
    assert page.locator(".option-btn").nth(4).evaluate("el=>el.classList.contains('selected')")
    page.evaluate("localStorage.clear()")
    fake_login("#invite=example-invite")
    page.wait_for_url("**/companion/plan/p1")
    page.goto("http://portal.test/analysis/std-a")
    page.get_by_text("Performance Analysis",exact=True).last.wait_for()
    page.get_by_text("Correct Answers (+2 each)",exact=True).wait_for()
    assert not page.locator(".plan-person").count()
    page.goto("http://portal.test/tests/std1?mode=analysis&attemptId=std-a")
    page.locator(".option-btn").nth(4).wait_for(timeout=5000)
    assert "correct-show" in page.locator(".option-btn").nth(4).get_attribute("class")
    page.goto("http://portal.test/attempted")
    page.get_by_text("Shared mock · Attempt 1",exact=True).wait_for(timeout=6000)
    page.get_by_text("Solution",exact=True).first.click()
    menu=page.get_by_role("button",name="Plan Members (2)")
    menu.click(timeout=6000)
    page.get_by_text("Question",exact=True).first.click()
    assert menu.get_attribute("aria-expanded")=="false"
    assert page.locator(".plan-skipped [title=Priya]").count()==1
    assert page.locator(".option-btn.correct-show .plan-face").count()==1
    page.goto("http://portal.test/analysis/a1")
    page.get_by_text("Plan comparison",exact=True).wait_for(timeout=6000)
    assert page.locator(".plan-person").count()==2
    assert not page.get_by_text("By question",exact=True).count()
    plan['members']=[dict(user_id=102,role='editor',name='Tester',username='tester')]
    for role in ['owner','admin']:
        plan['my_role']=role
        page.goto("http://portal.test/companion")
        page.get_by_title("Share & Permissions").first.click()
        invite=page.get_by_label("Invite role")
        invite.wait_for()
        assert ('Admin' in invite.inner_text())==(role=='owner')
        picker=page.get_by_label("Role for Tester")
        if role=='owner':
            picker.select_option("admin")
            page.wait_for_function("""()=>document.querySelector('[aria-label="Role for Tester"]').value==='admin'""")
            assert ('PATCH','/api/companion/plans/p1/members/102',{'role':'admin'}) in calls
        else:assert not picker.count()
        page.goto("http://portal.test/companion/plan/p1")
        page.get_by_title("Collaborators",exact=True).click()
        page.locator(".gcal-left.collapsed").wait_for(state="attached")
        page.get_by_text("Copy invite link",exact=True).wait_for()
        page.get_by_text("Copy invite link",exact=True).click()
        assert page.evaluate("window.testClip")=="http://portal.test/companion/join/example-invite"
        page.get_by_label("Close collaborators").click()
        page.locator(".gcal-left:not(.collapsed)").wait_for(state="attached")
        page.get_by_title("Calendar Settings").click()
        page.get_by_text("Sharing settings",exact=True).click()
        invite.wait_for()
        assert ('Admin' in invite.inner_text())==(role=='owner')
        if role=='owner':
            picker.wait_for()
            assert picker.input_value()=='admin'
        else:assert not picker.count()
    page.goto("http://portal.test/companion")
    page.locator(".cp-home-edit").first.click()
    page.locator(".de-shell .sd-entry").first.wait_for()
    page.set_viewport_size({"width":390,"height":844})
    page.locator(".de-shell .gcal-left").wait_for(state="hidden")
    page.locator(".cp-v9-day-row").first.click()
    notes=page.locator(".de-card textarea")
    notes.wait_for()
    assert notes.evaluate("e=>e.offsetWidth>=e.parentElement.clientWidth-2")
    assert not errors,errors
    page.goto("http://portal.test/practice")
    page.locator("select").first.select_option("1")
    page.locator(".start-practice-btn").click()
    page.get_by_text("Begin Test",exact=True).wait_for()
    assert not any(path=="/api/practice/generate" for _,path,_ in calls)
    page.get_by_text("Begin Test",exact=True).evaluate("(b)=>{b.click();b.click()}")
    page.get_by_text("Submit Practice",exact=True).wait_for()
    assert sum(path=="/api/practice/generate" for _,path,_ in calls)==1
    page.locator(".option-btn").first.click()
    page.wait_for_function("Object.keys(sessionStorage).some(k=>k.includes('checkpoint:/practice/session/pqa') && JSON.parse(sessionStorage[k]).handoff.userAnswers[0] === 'a')")
    page.reload()
    page.locator(".option-btn.selected").first.wait_for()
    page.route("**/api/practice/submit",lambda route:route.fulfill(status=503,json={"detail":"Temporary failure"}))
    page.get_by_text("Submit Practice",exact=True).click()
    page.get_by_text("Submit Now",exact=True).click()
    page.get_by_text("Temporary failure",exact=False).wait_for()
    page.locator(".option-btn.selected").first.wait_for()
    page.route("**/api/practice/submit",lambda route:route.fulfill(json={"success":True}))
    page.get_by_text("Submit Practice",exact=True).click()
    page.get_by_text("Submit Now",exact=True).click()
    page.wait_for_function("!Object.keys(sessionStorage).some(k=>k.includes('checkpoint:/practice/session/pqa'))")
    page.evaluate("sessionStorage.setItem('practiceQuestions',JSON.stringify([{questionId:'old',question:'Old practice question'}]))")
    page.goto("http://portal.test/practice/session/different-session")
    page.get_by_text("No active practice session",exact=False).wait_for()
    assert not any(path=="/api/auth/checkpoint" and body and "different-session" in body.get("path","") for _,path,body in calls)
    assert not errors,errors
    print("PASS: recovery on refresh, failed submission, successful retry, and practice isolation.")
    print("PASS: React homepage, nested progress, mock launch/countdown/draft, calendar settings, draft-safe editor collapse, regular non-Companion test and result routes.")
    browser.close()
