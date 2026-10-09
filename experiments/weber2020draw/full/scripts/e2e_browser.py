import sys
from playwright.sync_api import sync_playwright
OUT = sys.argv[1]
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 1400, "height": 900}, accept_downloads=True)
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("dialog", lambda d: d.accept())
    pg.goto("http://localhost:5199/")
    pg.click("#sample-btn")
    pg.wait_for_function("!document.getElementById('start-btn').disabled")
    # draw an extra mask stroke during setup
    box = pg.locator("#base-canvas").bounding_box()
    pg.mouse.move(box["x"] + 20, box["y"] + 20); pg.mouse.down(); pg.mouse.move(box["x"] + 60, box["y"] + 30, steps=5); pg.mouse.up()
    pg.screenshot(path=f"{OUT}/1-setup.png")
    pg.click("#start-btn")
    pg.wait_for_selector("#progress-card:not(.hidden)")
    pg.wait_for_timeout(6000)
    pg.screenshot(path=f"{OUT}/2-training.png")
    pg.wait_for_selector("#refine:not(.hidden)", timeout=240000)
    pg.screenshot(path=f"{OUT}/3-restored.png")
    # process 2: paint
    pg.fill("#paint-iterations", "100")
    pg.mouse.move(box["x"] + 300, box["y"] + 100); pg.mouse.down(); pg.mouse.move(box["x"] + 380, box["y"] + 140, steps=8); pg.mouse.up()
    pg.click("#paint-apply")
    pg.wait_for_selector("#progress-card:not(.hidden) #cancel-btn:not(.hidden)")
    pg.wait_for_selector("#refine:not(.hidden)", timeout=120000)
    pg.screenshot(path=f"{OUT}/4-after-paint.png")
    # process 3: mask
    pg.click("#tabs button[data-tab=mask]")
    pg.fill("#mask-iterations", "100")
    pg.mouse.move(box["x"] + 100, box["y"] + 300); pg.mouse.down(); pg.mouse.move(box["x"] + 200, box["y"] + 320, steps=8); pg.mouse.up()
    pg.click("#mask-apply")
    pg.wait_for_timeout(500)
    pg.wait_for_selector("#refine:not(.hidden)", timeout=120000)
    pg.screenshot(path=f"{OUT}/5-after-mask.png")
    print(pg.inner_text("#session-info"))
    # process 4: export
    pg.click("#tabs button[data-tab=export]")
    with pg.expect_download() as dl:
        pg.click("#export-btn")
    dl.value.save_as(f"{OUT}/export.png")
    print("download", dl.value.suggested_filename, "errors", errs)
    b.close()
