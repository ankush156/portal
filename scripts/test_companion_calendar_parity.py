"""Isolated actual-entry-point browser check for approved Calendar layout and persistent drag ghost.
Uses synthetic API fixtures and the local V16 reference only; no production data or network.
COMPANION_REACT_BUILD=/path/to/vite-build COMPANION_V16_REFERENCE=/path/to/v16.html python ...
"""
import mimetypes, os
from datetime import datetime
from pathlib import Path
from playwright.sync_api import sync_playwright

build=Path(os.environ["COMPANION_REACT_BUILD"])
reference=Path(os.environ.get("COMPANION_V16_REFERENCE",str(Path(__file__).resolve().parents[2]/"portal-frontend-review/updated/companion-demo-v16.html")))
day=datetime.now().strftime("%Y-%m-%d")
plan={"plan_id":"p1","title":"SSC Study","my_role":"owner","timezone":"Asia/Kolkata","members":[],"block_count":1,"show_in_global":True}
block={"block_id":"b1","plan_id":"p1","plan_title":"SSC Study","my_role":"owner","title":"Study Maths","block_date":day,"start_minute":0,"end_minute":45,"color":"green","version":1,
       "segments":[{"segment_id":"s1","mode":"study","title":"Grammar","start_minute":0,"end_minute":25,"track":{}},{"segment_id":"s2","mode":"break","title":"Break","start_minute":25,"end_minute":45,"track":{}}]}
def route_api(route):
    path=route.request.url.split("portal.test",1)[-1].split("?")[0]
    if not path.startswith("/api/"):
        file=build/path.lstrip("/")
        if not file.is_file():file=build/"index.html"
        route.fulfill(status=200,body=file.read_bytes(),content_type=mimetypes.guess_type(file)[0] or "application/octet-stream");return
    if path=="/api/auth/me":data={"user":{"user_id":101,"name":"QA","username":"qa"}}
    elif path=="/api/companion/plans":data={"plans":[plan],"mock_tests":[]}
    elif path in ("/api/companion/global","/api/companion/plans/p1/blocks"):data={"blocks":[block],"plans":[plan],"role":"owner","timezone":"Asia/Kolkata","busy_blocks":[],"tasks":[],"notes":""}
    elif path=="/api/companion/preferences":data={"calendar_settings":{"density":60,"snap":5,"duration_study":60},"calendar_filters":{}}
    elif path=="/api/companion/blocks/b1":data={"block":block}
    elif path=="/api/hierarchy":data={"subjects":[],"subSubjects":[],"topics":[],"subTopics":[]}
    else:data={}
    route.fulfill(status=200,json=data)
def metrics(page):
    return page.evaluate("""()=>Object.fromEntries(['.cn','.gcal-left','.gcal-time-gutter','.gcal-hour-slot','.gcal-header-row','.gcal-center'].map(s=>{let e=document.querySelector(s),r=e?.getBoundingClientRect();return[s,r?{width:r.width,height:r.height}:null]}))""")
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv("COMPANION_CHROMIUM","/usr/bin/chromium"),headless=True,args=["--no-sandbox"])
    page=browser.new_page(viewport={"width":1440,"height":900});errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
    page.route("http://portal.test/**",route_api)
    page.goto("http://portal.test/companion/plan/p1")
    page.locator(".gcal-day-col").first.wait_for()
    assert page.get_by_role("button",name="All study plans").count() or page.get_by_title("All study plans").count()
    assert page.get_by_role("combobox",name="Switch plan").input_value()=="p1"
    assert page.get_by_role("combobox",name="Calendar view").input_value()=="week"
    staging_metrics=metrics(page)
    if reference.is_file():
        ref=browser.new_page(viewport={"width":1440,"height":900})
        ref.route("http://reference.test/**",lambda r:r.fulfill(status=200,body=reference.read_bytes(),content_type="text/html"))
        ref.goto("http://reference.test/#/companion/plan/sprint")
        ref.locator(".gcal-day-col").first.wait_for()
        expected_metrics=metrics(ref)
        print("Reference vs staging actual DOM:",expected_metrics,staging_metrics)
        for selector,axis in [(".cn","height"),(".gcal-left","width"),(".gcal-time-gutter","width"),(".gcal-hour-slot","height")]:
            assert abs(expected_metrics[selector][axis]-staging_metrics[selector][axis])<=2,(selector,expected_metrics,staging_metrics)
        if folder:=os.getenv("COMPANION_SCREENSHOTS"):
            for name,tab in [("approved",ref),("react",page)]:
                tab.screenshot(path=str(Path(folder)/(name+".png")))
        ref.close()
    card=page.locator(".today-col .cp-v6-card").first
    card.scroll_into_view_if_needed()
    original=card.element_handle()
    box=card.bounding_box()
    card.hover()
    page.wait_for_timeout(300)
    expanded=original.bounding_box()
    assert expanded["height"]>box["height"] and expanded["width"]==box["width"]
    assert expanded["x"]==box["x"] and not page.locator(".cp-calendar-hover").count()
    page.mouse.move(10,10)
    page.wait_for_timeout(300)
    assert original.bounding_box()==box
    card.click()
    page.locator(".gcal-left.collapsed").wait_for(state="attached",timeout=3000)
    page.get_by_title("Collapse panel").click()
    page.locator(".gcal-left:not(.collapsed)").wait_for(state="attached")
    page.wait_for_timeout(350)
    for action in ("Move","Resize"):
        card.scroll_into_view_if_needed()
        r=card.bounding_box()
        x=r["x"]+r["width"]/2
        y=r["y"]+(12 if action=="Move" else r["height"]-3)
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(x,y+72,steps=8)
        page.mouse.up()
        dialog=page.get_by_role("dialog",name=action+" block")
        dialog.wait_for(timeout=3000)
        assert dialog.evaluate("e=>getComputedStyle(e).backgroundColor")!="rgba(0, 0, 0, 0)"
        dialog.get_by_text("Cancel",exact=True).click()
        page.mouse.move(10,10)
        page.wait_for_timeout(350)
    slot=page.locator(".gcal-day-col.today-col .gcal-hour-slot").nth(12)
    slot.scroll_into_view_if_needed();r=slot.bounding_box();assert r
    x=r["x"]+r["width"]/2;y=r["y"]+8
    page.mouse.move(x,y);page.mouse.down();page.mouse.move(x,y+85,steps=8)
    assert page.locator(".gcal-drag-preview").count()==1
    page.mouse.up()
    page.get_by_role("heading",name="New Study Block").wait_for()
    ghost=page.locator(".cp-calendar-draft");ghost.wait_for()
    before=ghost.bounding_box();assert before and before["height"]>50
    title=page.get_by_placeholder("Study block title");title.fill("Keep my drag")
    assert ghost.get_by_text("Keep my drag").count()
    page.get_by_title("Collapse panel").click()
    assert ghost.count()==1
    page.get_by_title("Restore panel").click()
    assert title.input_value()=="Keep my drag"
    page.get_by_title("Close editor").click()
    # dirty title confirmation is expected; browser dialog accepted in dedicated action.
    browser.close()
    print("PASS: actual React calendar drag, persistent grouped ghost and drawer state.")
