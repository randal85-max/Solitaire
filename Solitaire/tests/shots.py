import asyncio, subprocess, sys, time
from playwright.async_api import async_playwright
URL = "http://127.0.0.1:47699/"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        errors = []
        for name, vp, touch in [("desk", (1280, 800), False), ("phone", (390, 844), True), ("land", (844, 390), True)]:
            ctx = await b.new_context(viewport={"width": vp[0], "height": vp[1]}, has_touch=touch)
            pg = await ctx.new_page()
            pg.on("console", lambda m: errors.append(m.text) if m.type in ("error", "warning") else None)
            pg.on("pageerror", lambda e: errors.append(str(e)))
            await pg.goto(URL); await pg.wait_for_timeout(2500)
            await pg.screenshot(path=f"/tmp/shots/{name}.png")
            await pg.get_by_label("New Game").click(); await pg.wait_for_timeout(500)
            await pg.screenshot(path=f"/tmp/shots/{name}-new.png")
            await pg.keyboard.press("Escape"); await pg.get_by_label("Settings").click(); await pg.wait_for_timeout(500)
            await pg.screenshot(path=f"/tmp/shots/{name}-set.png")
            await ctx.close()
        await b.close()
        print("errors:", errors)
srv = subprocess.Popen([sys.executable, "release/solitaire.py", "--no-browser", "--port", "47699"], stdout=subprocess.DEVNULL)
time.sleep(1)
try: asyncio.run(main())
finally: srv.terminate()
