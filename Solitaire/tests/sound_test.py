"""Checks that each game action actually produces audio, mute silences it, and Vegas pass limits show."""
import asyncio, json, pathlib, subprocess, sys, time
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
ok = True
def check(n, c, d=""):
    global ok; ok &= bool(c); print(("PASS " if c else "FAIL ") + n, "" if c else d, flush=True)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page()
        await pg.add_init_script("""window.__n=0; for (const C of [AudioBufferSourceNode, OscillatorNode]) { const s=C.prototype.start; C.prototype.start=function(...a){ __n++; return s.apply(this,a) } }""")
        errs = []; pg.on("console", lambda m: errs.append(m.text) if m.type in ("error", "warning") else None)
        await pg.goto("http://127.0.0.1:47697/"); await pg.wait_for_timeout(2500)
        async def sounds(action):
            await pg.evaluate("__n=0"); await action(); await pg.wait_for_timeout(600); return await pg.evaluate("__n")
        await pg.mouse.click(5, 300)
        async def new():
            await pg.keyboard.press("n"); await pg.locator('[data-mode="vegas"]').click(); await pg.wait_for_timeout(1500)
        check("dealing sound", await sounds(new) >= 10)
        check("stock sound", await sounds(lambda: pg.keyboard.press("d")) >= 1)
        check("card movement (undo) sound", await sounds(lambda: pg.keyboard.press("z")) >= 1)
        await pg.keyboard.press("m")
        check("muted: silence", await sounds(lambda: pg.keyboard.press("d")) == 0)
        await pg.keyboard.press("m")
        for _ in range(30):
            await pg.keyboard.press("d"); await pg.wait_for_timeout(30)
        await pg.wait_for_timeout(700)
        slot = await pg.locator('[data-slot="stock"]').inner_text()
        check("Vegas Draw 1 shows no further passes", "✕" in slot, slot)
        g = json.loads(await pg.evaluate("localStorage.getItem('randal-solitaire.v1.game')"))
        check("Vegas allows exactly one pass", g["moves"] >= 24 and g["state"]["stock"] == [] and g["state"]["pass"] == 1, (g["moves"], g["state"]["pass"]))
        check("Vegas shows -$52 score and bank", await pg.get_by_test_id("score").inner_text() == "-$52" and await pg.get_by_test_id("bank").inner_text() == "-$52")
        check("no console errors", not errs, errs)
        await b.close()
srv = subprocess.Popen([sys.executable, str(ROOT / "release" / "solitaire.py"), "--no-browser", "--port", "47697"], stdout=subprocess.DEVNULL); time.sleep(1)
try: asyncio.run(main())
finally: srv.terminate()
sys.exit(0 if ok else 1)
