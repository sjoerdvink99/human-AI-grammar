"""Headless browser walkthrough of processes 1-3 for two photos (needs: pip install playwright).
Start the server first, ideally with LLM_PROVIDER=mock. Screenshots go to .e2e/."""
import os; os.makedirs(".e2e", exist_ok=True)
import time, math
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"])
    pg = b.new_page(viewport={"width":1400,"height":900})
    pg.on("console", lambda m: print("console:", m.text))
    pg.goto("http://127.0.0.1:8765/")
    pg.select_option("#viewSeconds", "10")
    pg.click("#startBtn")
    for photo in range(2):
        pg.wait_for_selector("#calibration.active")
        while pg.is_visible("#calibration.active"):
            box = pg.eval_on_selector("#dot", "e=>{const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]}")
            pg.mouse.move(*box); time.sleep(0.03)
        pg.wait_for_selector("#stage.active")
        t0=time.time()
        while time.time()-t0 < 9:
            b_ = pg.eval_on_selector("#photo","e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]}")
            k=time.time()-t0
            pg.mouse.move(b_[0]+b_[2]*(0.72+0.04*math.sin(k*5)), b_[1]+b_[3]*(0.6+0.03*math.cos(k*7))); time.sleep(0.05)
        pg.wait_for_selector("#heatmapInset", state="visible", timeout=30000)
        pg.screenshot(path=f".e2e/stage{photo}.png")
        for turn in range(2):
            pg.wait_for_selector("#controls button, #controls textarea", timeout=60000)
            if pg.is_visible("text=I'm finished"):
                time.sleep(1); pg.click("text=I'm finished")
            pg.wait_for_selector("#controls textarea", timeout=20000)
            pg.fill("#controls textarea", f"I remember this, turn {turn}")
            pg.screenshot(path=f".e2e/turn{photo}{turn}.png")
            pg.click("text=Send")
            time.sleep(0.5)
        print("photo", photo, "speech:", pg.inner_text("#speech"))
    pg.wait_for_selector("#calibration.active", timeout=60000)
    print("advanced to calibration for photo 3: OK")
    b.close()
