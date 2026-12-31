"""Exercise the compiled PYQ screens with a local, isolated browser fixture."""
import mimetypes
import os
from datetime import datetime, timezone, timedelta
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

build = Path(__file__).resolve().parents[1] / "frontend-react" / "dist"
now = datetime.now(timezone.utc)
stamp = now.isoformat()
title = "SSC CGL 2025 (Held On: 26 Sept, 2025 Shift 1)"
latest = dict(id="pyq-old", submitted=stamp, score=156, maximum=200)
answers = [dict(questionId="q", wasMarkedReview=True,selectedAnswer="a", isCorrect=True, timeSpentSeconds=3)]
submitted = []
starts = []
errors = []


def serve(route):
    req = route.request
    url = urlsplit(req.url)
    path = url.path
    if not path.startswith("/api/"):
        file = build / path.lstrip("/")
        if not file.is_file():
            file = build / "index.html"
        route.fulfill(body=file.read_bytes(), content_type=mimetypes.guess_type(file)[0] or "text/html")
        return
    data = {}
    if path == "/api/auth/me":
        data = {"user": {"user_id": 101, "name": "QA", "username": "qa"}}
    elif path == "/api/pyq/catalogue":
        data = [dict(org="SSC",exam=e,papers=n) for e,n in zip(("CGL","CHSL","CPO"),(338,321,80))]
        if "exam=CGL" in url.query:
            data = [dict(id=str(i),date="2025-09-26",shift=i+1,name=title.replace("Shift 1","Shift "+str(i+1)),tier=1,year=2025,
                         sections={"Reasoning":25,"General Awareness":25,"Quantitative Aptitude":25,"English":25},
                         history={"":{"latest": latest},"Reasoning":{"latest":latest}} if i==0 else {"":{"latest":dict(latest,score=score)}} if (score:={3:140,4:139}.get(i)) else {})
                    for i in range(5)]
    elif path.startswith("/api/pyq/setup/"):
        data=dict(title=title,exam="SSC CGL",tier=1,minutes=60,practice=False,schemes=[[2,0.5]],
                  returnPath="/previous-year?org=SSC&exam=CGL",
                  parts=[dict(name=n,minutes=15,marks=50,count=25) for n in
                         ("Reasoning","General Awareness","Quantitative Aptitude","English")])
    elif path.startswith("/api/pyq/start/"):
        starts.append(req.post_data_json)
        assert req.headers.get("x-mock-device")
        data = {"id":"pyq-new"}
    elif path.endswith("/attempts") and path.startswith("/api/tests/"):
        data = {"attempts":[dict(attemptId="pyq-old",attemptNo=2,score=2),dict(attemptId="pyq-first",attemptNo=1,score=0)]}
    elif path.startswith("/api/tests/"):
        rid=path.split("/")[-1]
        done=rid!="pyq-auto" and (rid!="pyq-new" or bool(submitted))
        clock=datetime.now(timezone.utc)
        cp=dict(pyq=True,returnPath="/previous-year?org=SSC&exam=CGL",runId=rid,status="submitted" if done else "in_progress",attemptId=rid if done else None,
                expiresAt=(clock+timedelta(seconds=3)).isoformat(),serverNow=clock.isoformat(),durationSeconds=3)
        if not done:
            cp.update(language="hi",startedAt=clock.isoformat(),durationSeconds=123,
                      parts=[dict(name="Reasoning",end=120,seconds=120),dict(name="English",end=123,seconds=3)],
                      expiresAt=(clock+timedelta(seconds=123)).isoformat())
        if rid=="pyq-auto":
            cp["parts"][0].update(end=2,seconds=2)
            cp["parts"][1].update(seconds=121)
        data=dict(testId=rid,testName=title,nextAttemptNo=1,isMockTest=True,companion=cp,
                  questions=[dict(questionId="q",sectionName="Reasoning",correctAnswer="a" if done else "",
                                  contentJson=[dict(type="html",content="Select a colour")],
                                  optionsJson=[dict(id="a",text="Blue"),dict(id="b",text="Red")])])
        if not done:
            data["questions"].append(dict(data["questions"][0],sectionName="English",questionId="q2"))
    elif path.startswith("/api/pyq/runs/"):
        assert req.headers.get("x-mock-device")
        data={"saved":True}
        if req.post_data_json.get("advance"):
            clock=datetime.now(timezone.utc)
            data.update(parts=[dict(name="Reasoning",end=0,seconds=120),dict(name="English",end=3,seconds=3)],
                        expiresAt=(clock+timedelta(seconds=3)).isoformat(),serverNow=clock.isoformat())
    elif path=="/api/attempts":
        submitted.append(req.post_data_json)
        if len(submitted)==1:
            route.abort("internetdisconnected")
            return
        data={"attemptId":"pyq-new"}
    elif path.startswith("/api/attempts/"):
        rid=path.split("/")[-1]
        data=dict(testId=rid,attemptId=rid,startedAt=stamp,timeTaken=3,score=2,correctCount=1,incorrectCount=0,
                  unansweredCount=0,totalQuestions=1,accuracy=100,completionRate=100,answers=answers,
                  companion=dict(pyq=True,sections={},earned=2,penalty=0,positive=2,negative=.5,maximum=2))
    route.fulfill(json=data)


with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("COMPANION_CHROMIUM"),headless=True)
    page=browser.new_page(viewport={"width":1536,"height":780})
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.set_default_timeout(8000)
    page.route("http://portal.test/**",serve)
    page.goto("http://portal.test/previous-year")
    try:
        page.get_by_text("SSC CGL",exact=True).click()
        page.get_by_text("Rank XX/XX").first.wait_for()
        page.get_by_text("Shift 1",exact=True).wait_for()
        meters=page.get_by_role("meter")
        assert meters.count()==3
        for i,(percent,level) in enumerate([(78,'high'),(70,'high'),(69.5,'low')]):
            meter=meters.nth(i)
            assert float(meter.get_attribute('aria-valuenow'))==percent
            assert meter.locator('.'+level).count()==1
            # Measure both widths in one layout frame while web fonts finish loading.
            actual = meter.evaluate("(el) => el.firstElementChild.getBoundingClientRect().width / el.getBoundingClientRect().width * 100")
            assert abs(actual-percent)<0.1, (actual,percent)
        for selector,width in [(".pyq-header-card",1072),(".pyq-row",766),(".pyq-filter-sidebar",290)]:
            measured=page.locator(selector).first.bounding_box()["width"]
            print(selector,measured)
            assert abs(measured-width)<1
        page.set_viewport_size({"width":390,"height":844})
        page.evaluate("document.documentElement.classList.add('dark')")
        page.wait_for_timeout(350)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.set_viewport_size({"width":1536,"height":780})
        page.evaluate("document.documentElement.classList.remove('dark')")
        page.get_by_text("Sectional Tests",exact=True).click()
        page.get_by_text("Reasoning (25 Qs)").wait_for()
        page.get_by_text("Solutions",exact=True).click()
        page.locator('select[aria-label="Attempt history"]').wait_for()
        page.locator(".palette-node.was-reviewed.correct").wait_for()
        page.get_by_text("Marked for Review Only").click()
        page.goto("http://portal.test/previous-year?org=SSC&exam=CGL")
        page.get_by_text("Start Test",exact=True).first.click()
        page.get_by_label("Total duration minutes").fill("80")
        assert page.locator("tbody").get_by_text("20 min").count()==4
        page.get_by_text("By section",exact=True).click()
        page.get_by_label("Quantitative Aptitude minutes").fill("25")
        assert page.get_by_text("70 min",exact=True).count()>=2
        page.locator("input[type=radio]").last.check()
        assert not starts
        page.get_by_text("Begin Test").evaluate("(b)=>{b.click();b.click()}")
        page.get_by_text("Save & return",exact=True).click()
        assert len(starts)==1 and starts[0]["language"]=="hi" and starts[0]["seconds"]["Quantitative Aptitude"]==1500
        page.get_by_text("Start Test",exact=True).first.click()
        page.get_by_text("Begin Test").click()
        assert page.locator("#lang-select").input_value()=="hi"
        page.get_by_text("Blue",exact=True).first.click()
        page.get_by_text("Mark for Review",exact=True).click()
        page.locator(".next-section").click()
        page.get_by_text("Cancel",exact=True).click()
        page.locator(".next-section").click()
        page.get_by_role("dialog").get_by_text("Next Section →").click()
        page.locator(".section-tab-btn.active",has_text="English").wait_for()
        assert page.locator(".section-tab-btn").first.is_disabled()
        page.context.set_offline(True)
        page.wait_for_timeout(3600)
        page.context.set_offline(False)
        page.wait_for_url("**/analysis/pyq-new")
        page.wait_for_timeout(700)
        assert submitted[0]["autoExpired"] and submitted[0]["answers"][0]["selectedAnswer"]=="a"
        assert len(submitted)==2 and submitted[0]==submitted[1]
        assert submitted[0]["answers"][0]["wasMarkedReview"]
        page.locator(".qcell.was-reviewed").first.wait_for()
        assert not errors,errors
        page.goto("http://portal.test/tests/pyq-auto")
        page.locator(".section-tab-btn.active",has_text="Reasoning").wait_for()
        page.locator(".section-tab-btn.active",has_text="English").wait_for(timeout=5500)
        assert page.locator(".section-tab-btn").first.is_disabled()
        assert len(submitted)==2 and not errors
        print("PYQ UI OK")
    finally:
        print(page.url,ascii(errors))
        browser.close()
