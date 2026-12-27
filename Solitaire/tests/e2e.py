"""End-to-end tests: play the real interface (served by release/solitaire.py) in Chromium."""
import asyncio, json, pathlib, subprocess, sys, time
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
FX = json.loads((ROOT / "tests" / "fixtures.json").read_text())
URL = "http://127.0.0.1:47698/"
NS = "randal-solitaire.v1."
results, errors = [], []

def check(name, cond, detail=""):
    results.append((name, bool(cond)))
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  {detail}"), flush=True)

async def boot(browser, store=None, vp=(1280, 800), touch=False, speed="off"):
    ctx = await browser.new_context(viewport={"width": vp[0], "height": vp[1]}, has_touch=touch)
    data = {"settings": {"speed": speed, "sound": True}}
    for k, v in (store or {}).items():
        data[k] = {**data.get(k, {}), **v} if k == "settings" else v
    await ctx.add_init_script("""(() => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded','1');
      localStorage.clear(); const d = %s; for (const k in d) localStorage.setItem('%s'+k, typeof d[k]==='string'? d[k] : JSON.stringify(d[k])); })()""" % (json.dumps(data), NS))
    await ctx.add_init_script("""window.__ev=[]; for (const t of ['pointerdown','pointerup','pointercancel','lostpointercapture','gotpointercapture']) addEventListener(t, e => { __ev.push([t, Math.round(performance.now()), e.pointerId, Math.round(e.clientX), Math.round(e.clientY), e.target.className.baseVal ?? e.target.className, e.target.closest?.('[data-card]')?.dataset.card]); if (__ev.length>12) __ev.shift() }, true)""")
    pg = await ctx.new_page()
    pg.on("console", lambda m: errors.append(m.text) if m.type in ("error", "warning") else None)
    pg.on("pageerror", lambda e: errors.append(str(e)))
    await pg.goto(URL)
    await pg.wait_for_selector("[data-card]", state="attached")
    await pg.wait_for_timeout(250)
    return pg

async def game(pg): return json.loads(await pg.evaluate(f"localStorage.getItem('{NS}game')"))
async def prof(pg): return json.loads(await pg.evaluate(f"localStorage.getItem('{NS}profile')") or "null")
async def text(pg, tid): return await pg.get_by_test_id(tid).inner_text()

async def box(pg, sel): return await pg.locator(sel).bounding_box()

async def card_point(pg, card):
    b = await box(pg, f'[data-card="{card}"]')
    return b["x"] + b["width"] * 0.5, b["y"] + min(9, b["height"] / 2)

async def dest_point(pg, state, to):
    kind, i = to["kind"], to["i"]
    pile = state["foundations"][i] if kind == "foundation" else state["tableau"][i]["up"]
    if pile:
        b = await box(pg, f'[data-card="{pile[-1]}"]')
    else:
        b = await box(pg, f'[data-slot="{kind}:{i}"]')
    return b["x"] + b["width"] / 2, b["y"] + b["height"] / 2

def moving(state, m):
    f = m["from"]
    if f["kind"] == "waste": return state["waste"][-1]
    if f["kind"] == "foundation": return state["foundations"][f["i"]][-1]
    return state["tableau"][f["i"]]["up"][-m["count"]]

async def do_move(pg, m, how):
    await pg.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")  # let the cards be painted in place
    g = await game(pg); st = g["state"]
    if m["type"] != "move":
        b = await box(pg, '[data-slot="stock"]')
        await pg.mouse.click(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
    else:
        x, y = await card_point(pg, moving(st, m))
        tx, ty = await dest_point(pg, st, m["to"])
        if how == "drag":
            # pick up by the top strip; drop so that the card covers the target
            h = (await box(pg, f'[data-card="{moving(st, m)}"]'))["height"]
            await pg.mouse.move(x, y); await pg.mouse.down()
            await pg.mouse.move((x + tx) / 2, (y + ty) / 2, steps=2)
            await pg.mouse.move(tx, ty - h / 2 + 9, steps=2); await pg.mouse.up()
        else:
            await pg.mouse.click(x, y); await pg.mouse.click(tx, ty)
    await pg.wait_for_function(f"JSON.parse(localStorage.getItem('{NS}game')).moves === {g['moves'] + 1}", timeout=4000)

async def full_game(browser, name, how, vp=(1280, 800), speed="off"):
    fx = FX[name]
    pg = await boot(browser, {"game": fx["session"]}, vp=vp, speed=speed)
    if speed != "off": await pg.wait_for_timeout(2500)
    used_auto, done = False, 0
    try:
        for m in fx["sol"]:
            if await pg.get_by_label("Auto Complete").is_enabled():
                await pg.get_by_label("Auto Complete").click(); used_auto = True; break
            if speed != "off": await pg.wait_for_timeout(500)
            await do_move(pg, m, how); done += 1
        await pg.get_by_role("dialog", name="🎉 You Win!").wait_for(timeout=30000)
        won = True
    except Exception as e:
        won = False
        await pg.screenshot(path=f"/tmp/shots/fail-{name}.png")
        print("   events", json.dumps(await pg.evaluate("__ev")), "\n   moves", await text(pg, "moves"), "stored", (await game(pg))["moves"], "status", (await game(pg))["status"], "time", await text(pg,"time"), "notices", await pg.locator(".notice").all_inner_texts(), "dialog", await pg.get_by_role("dialog").count(), "hidden", await pg.evaluate("document.hidden"))
        g = await game(pg); m = fx["sol"][done]
        print("   stopped at move", done, str(e)[:100], "\n   move", m, "card", moving(g["state"], m) if m["type"]=="move" else None, "\n   state", json.dumps(g["state"]))
    check(f"{name}: full game won through the UI by {how} ({done} moves{' + auto complete' if used_auto else ''})", won)
    return pg

async def main():
    pathlib.Path("/tmp/shots").mkdir(exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch()

        # --- full games ---
        pg = await full_game(b, "draw1", "drag")
        pr = await prof(pg)
        check("win updates statistics", pr["played"] == 1 and pr["won"] == 1 and pr["streak"] == 1 and pr["bestScore"] > 0 and pr["bestTime"] > 0, pr)
        check("win awards badges", "first" in pr["badges"], pr["badges"])
        await pg.screenshot(path="/tmp/shots/win.png")
        await pg.reload(); await pg.wait_for_timeout(600)
        check("statistics survive a refresh", (await prof(pg))["won"] == 1)
        await pg.get_by_label("Statistics").click()
        check("statistics screen shows 100% win rate", "100%" in await pg.locator('[data-stat="Win percentage"]').inner_text())
        await pg.screenshot(path="/tmp/shots/stats.png")
        check("undo disabled after winning", await pg.get_by_label("Undo", exact=True).is_disabled())
        await pg.context.close()

        pg = await full_game(b, "draw3", "click"); await pg.context.close()
        if "--games" not in sys.argv:
            pg = await full_game(b, "draw3", "drag", speed="fast"); await pg.context.close()
        pg = await full_game(b, "vegas", "drag")
        pr = await prof(pg); g = await game(pg)
        check("Vegas win settles +$208 into the bank", pr["vegasBank"] == 208 and await text(pg, "bank") == "$208", (pr, await text(pg, "bank")))
        await pg.context.close()
        pg = await full_game(b, "daily", "drag")
        pr = await prof(pg)
        check("daily win pays coins and marks the date", pr["coins"] == 60 and pr["daily"] == ["2026-12-27"] and "daily" in pr["badges"], pr)
        await pg.context.close()
        pg = await full_game(b, "timed", "drag", vp=(390, 844))
        check("timed win awards Beat the Clock", "timed" in (await prof(pg))["badges"])
        await pg.context.close()

        if "--games" in sys.argv:
            await b.close(); return 0
        # --- basic controls ---
        fx = FX["draw1"]
        pg = await boot(b, {"game": fx["session"]})
        g0 = await game(pg)
        check("new deal: 7 columns + 24 stock", [len(c["down"]) for c in g0["state"]["tableau"]] == list(range(7)) and len(g0["state"]["stock"]) == 24)
        check("clock idle before first move", await text(pg, "time") == "0:00")
        await pg.keyboard.press("d"); await pg.wait_for_timeout(1400)
        g1 = await game(pg)
        check("keyboard D draws", len(g1["state"]["waste"]) == 1)
        check("clock runs after first move", await text(pg, "time") != "0:00")
        await pg.keyboard.press("z"); await pg.wait_for_timeout(150)
        check("undo restores the exact state", (await game(pg))["state"] == g0["state"])
        await pg.keyboard.press("y"); await pg.wait_for_timeout(150)
        check("redo restores the exact state", (await game(pg))["state"] == g1["state"])
        await pg.get_by_label("Undo", exact=True).click(); await pg.get_by_label("Redo", exact=True).click()
        check("undo/redo buttons work", (await game(pg))["state"] == g1["state"])

        # illegal drag is rejected
        st = (await game(pg))["state"]
        tops = [(i, c["up"][-1]) for i, c in enumerate(st["tableau"])]
        src, dst = next((a, d) for a in tops for d in tops
                        if a[0] != d[0] and not ((a[1] // 13) % 2 != (d[1] // 13) % 2 and d[1] % 13 == a[1] % 13 + 1))
        x, y = await card_point(pg, src[1]); tx, ty = await dest_point(pg, st, {"kind": "tableau", "i": dst[0]})
        await pg.mouse.move(x, y); await pg.mouse.down(); await pg.mouse.move(tx, ty, steps=4); await pg.mouse.up()
        await pg.wait_for_timeout(200)
        check("illegal drag leaves the board unchanged", (await game(pg))["state"] == st)
        nx, ny = await card_point(pg, src[1])
        check("illegally dragged card snaps back", abs(nx - x) < 2 and abs(ny - y) < 2, (x, y, nx, ny))
        # face-down cards cannot be dragged
        hidden = st["tableau"][6]["down"][0]
        x, y = await card_point(pg, hidden)
        await pg.mouse.move(x, y); await pg.mouse.down(); await pg.mouse.move(x - 500, y + 100, steps=4); await pg.mouse.up()
        check("face-down card cannot be moved", (await game(pg))["state"] == st)

        await pg.keyboard.press("h"); await pg.wait_for_timeout(200)
        hint = await text(pg, "hint")
        check("hint shows an explanation and highlights", "—" in hint and await pg.locator(".hint-from, .hint-to").count() > 0, hint)
        await pg.screenshot(path="/tmp/shots/hint.png")

        await pg.keyboard.press("p"); await pg.wait_for_timeout(100)
        t0 = await text(pg, "time")
        hidden_cards = await pg.locator("[data-card]").count()
        await pg.wait_for_timeout(1500)
        check("pause hides cards and freezes the clock", hidden_cards == 0 and await text(pg, "time") == t0)
        await pg.get_by_role("button", name="Resume").first.click(); await pg.wait_for_timeout(200)
        check("resume restores all 52 cards", await pg.locator("[data-card]").count() == 52)

        g = await game(pg)
        await pg.get_by_label("Restart").click()
        check("restart asks for confirmation", await pg.get_by_role("dialog", name="Please confirm").is_visible())
        await pg.get_by_role("button", name="Cancel").click()
        check("cancel keeps the game", (await game(pg))["state"] == g["state"])
        await pg.get_by_label("Restart").click(); await pg.get_by_test_id("confirm-yes").click(); await pg.wait_for_timeout(200)
        check("restart returns the same deal", (await game(pg))["state"] == g0["state"] and (await game(pg))["moves"] == 0)

        await pg.keyboard.press("d"); await pg.keyboard.press("n")
        await pg.locator('[data-mode="draw3"]').click()
        check("abandoning asks for confirmation", await pg.get_by_test_id("confirm-yes").is_visible())
        await pg.get_by_test_id("confirm-yes").click(); await pg.wait_for_timeout(500)
        g = await game(pg); pr = await prof(pg)
        check("new Draw 3 game dealt; loss recorded", g["config"]["draw"] == 3 and g["moves"] == 0 and pr["played"] == 1 and pr["won"] == 0 and pr["streak"] == 0, (g["config"], pr))
        await pg.keyboard.press("d"); await pg.wait_for_timeout(200)
        check("Draw 3 turns three cards", len((await game(pg))["state"]["waste"]) == 3)

        # a saved game comes back after refresh
        g = await game(pg); await pg.reload(); await pg.wait_for_timeout(600)
        check("game in progress survives a refresh", (await game(pg))["state"] == g["state"] and await text(pg, "moves") == "1")

        # settings
        await pg.get_by_label("Settings").click()
        for back in ["crimson", "emerald", "midnight", "sunset", "peacock"]:
            await pg.locator(f'[data-back="{back}"]').click()
        check("locked card backs are disabled", await pg.locator('[data-back="gold"]').is_disabled())
        for theme in ["ocean", "burgundy", "midnight", "ivory"]:
            await pg.locator(f'[data-theme-pick="{theme}"]').click()
            check(f"theme {theme} applies", await pg.locator(".app.theme-" + theme).count() == 1)
        await pg.get_by_role("group", name="Sound").get_by_role("button", name="Off").click()
        await pg.get_by_role("group", name="Animation speed").get_by_role("button", name="Slow").click()
        await pg.keyboard.press("Escape")
        await pg.screenshot(path="/tmp/shots/ivory.png")
        await pg.reload(); await pg.wait_for_timeout(1500)
        s = json.loads(await pg.evaluate(f"localStorage.getItem('{NS}settings')"))
        check("settings persist", (s["cardBack"], s["theme"], s["sound"], s["speed"]) == ("peacock", "ivory", False, "slow"), s)
        await pg.keyboard.press("m"); await pg.wait_for_timeout(100)
        check("M toggles sound", await pg.get_by_label("Sound on").count() == 1)
        await pg.get_by_label("Help").click()
        check("help opens with credit", "Developed by CA Randal Rodrigues" in await pg.get_by_role("dialog").inner_text())
        await pg.keyboard.press("Escape")
        await pg.get_by_label("Full screen").click(); await pg.wait_for_timeout(300)
        check("full screen button works", await pg.evaluate("!!document.fullscreenElement"))
        check("credit is visible on the table", await pg.locator("footer .credit").is_visible() and await pg.locator("footer .credit").inner_text() == "Developed by CA Randal Rodrigues")
        await pg.context.close()

        # --- double click to foundation, click-to-move selection ---
        deck_state = {**FX["draw1"]["session"]}
        st = {"stock": [], "waste": [], "fan": 0, "draw": 1, "maxPasses": 0, "pass": 1, "foundations": [[], [], [], []],
              "tableau": [{"down": [], "up": []} for _ in range(7)]}
        st["tableau"][0] = {"down": [1], "up": [0]}             # A of spades on a hidden 2
        used = {0, 1}
        st["stock"] = [c for c in range(52) if c not in used]
        pg = await boot(b, {"game": {**deck_state, "state": st}})
        x, y = await card_point(pg, 0)
        await pg.mouse.dblclick(x, y); await pg.wait_for_timeout(300)
        g = await game(pg)
        check("double-click sends a card to its foundation and flips the next", g["state"]["foundations"][0] == [0] and g["state"]["tableau"][0] == {"down": [], "up": [1]} and g["base"] == 15, g["state"]["tableau"][0])
        await pg.context.close()

        # --- auto complete ---
        st = {**st, "stock": [], "tableau": [{"down": [], "up": [s * 13 + r for r in range(12, -1, -1)] if s < 4 else []} for s, _ in enumerate(range(7))]}
        pg = await boot(b, {"game": {**deck_state, "state": st}}, speed="fast")
        check("auto complete offered when all cards are face up", await pg.get_by_label("Auto Complete").is_enabled())
        await pg.get_by_label("Auto Complete").click()
        await pg.get_by_test_id("celebration").wait_for(timeout=20000)
        await pg.wait_for_timeout(1500); await pg.screenshot(path="/tmp/shots/celebrate.png")
        await pg.get_by_role("dialog", name="🎉 You Win!").wait_for(timeout=15000)
        check("auto complete finishes with celebration and win dialog", len(sum((await game(pg))["state"]["foundations"], [])) == 52)
        await pg.context.close()

        # --- no moves left ---
        used = [8 + 2 * 0, 39 + 8, 26 + 4]   # 9 spades, 9 diamonds, 5 clubs
        st = {"stock": [], "waste": [8], "fan": 1, "draw": 1, "maxPasses": 1, "pass": 1, "foundations": [[], [], [], []],
              "tableau": [{"down": [], "up": []} for _ in range(7)]}
        st["tableau"][0]["up"] = [47]; st["tableau"][1]["up"] = [30]
        rest = [c for c in range(52) if c not in (8, 47, 30)]
        st["tableau"][2] = {"down": rest[:-1], "up": [rest[-1]]}
        st["tableau"][2]["up"] = [12]; st["tableau"][2]["down"] = [c for c in rest if c != 12]   # K spades: nowhere useful to go
        st["tableau"][3:] = [{"down": [], "up": []} for _ in range(4)]
        # occupy the empty columns so the King cannot travel
        pool = st["tableau"][2]["down"]
        for i, k in zip(range(3, 7), [25, 38, 51, 1]):
            pool.remove(k); st["tableau"][i]["up"] = [k]
        pg = await boot(b, {"game": {**FX["vegas"]["session"], "state": st, "moves": 3, "counted": True}})
        try:
            await pg.get_by_test_id("stuck").wait_for(timeout=4000); ok = True
        except Exception: ok = False
        check("no-moves-remaining notification appears", ok)
        await pg.screenshot(path="/tmp/shots/stuck.png")
        await pg.context.close()

        # --- timed expiry ---
        pg = await boot(b, {"game": {**FX["timed"]["session"], "elapsed": 418, "moves": 1, "counted": True}, "profile": {"played": 1, "streak": 4}})
        await pg.get_by_role("dialog", name="⌛ Time’s Up").wait_for(timeout=8000)
        pr = await prof(pg)
        check("time limit ends the game and breaks the streak", pr["streak"] == 0 and (await game(pg))["status"] == "lost", pr)
        await pg.get_by_role("button", name="Retry deal").click(); await pg.wait_for_timeout(200)
        check("retry deal after time-up", (await game(pg))["status"] == "playing" and await text(pg, "time") == "7:00")
        await pg.context.close()

        # --- damaged storage ---
        pg = await boot(b, {"game": "{not json", "profile": '{"played":"x","badges":null}'})
        check("damaged saved data is ignored safely", await pg.locator("[data-card]").count() == 52)
        await pg.context.close()
        pg = await boot(b, {"game": {"config": {}, "state": {"stock": [1, 1]}}, "settings": {"theme": 5}})
        check("invalid saved game is replaced by a new deal", len((await game(pg))["state"]["stock"]) == 24)
        await pg.context.close()

        # --- touch ---
        fx = FX["draw1"]
        for vp in [(390, 844), (844, 390), (820, 1180)]:
            pg = await boot(b, {"game": fx["session"]}, vp=vp, touch=True)
            cdp = await pg.context.new_cdp_session(pg)
            async def touch(kind, x=None, y=None):
                await cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [] if x is None else [{"x": x, "y": y}]})
            moved = drags = 0
            for m in fx["sol"][:30]:
                await pg.wait_for_timeout(40)
                g = await game(pg)
                if m["type"] != "move":
                    bx = await box(pg, '[data-slot="stock"]')
                    await pg.touchscreen.tap(bx["x"] + bx["width"] / 2, bx["y"] + bx["height"] / 2)
                else:
                    x, y = await card_point(pg, moving(g["state"], m)); tx, ty = await dest_point(pg, g["state"], m["to"])
                    h = (await box(pg, f'[data-card="{moving(g["state"], m)}"]'))["height"]
                    ey = ty - h / 2 + 9
                    await touch("touchStart", x, y)
                    for i in range(1, 5): await touch("touchMove", x + (tx - x) * i / 4, y + (ey - y) * i / 4)
                    await touch("touchEnd"); drags += 1
                try:
                    await pg.wait_for_function(f"JSON.parse(localStorage.getItem('{NS}game')).moves === {g['moves'] + 1}", timeout=3000); moved += 1
                except Exception: break
                await pg.wait_for_timeout(30)
            check(f"touch drag and tap on {vp[0]}x{vp[1]} ({moved}/30 moves, {drags} drags)", moved == 30)
            bd = await box(pg, '[data-testid="board"]')
            before = (await game(pg))["moves"]
            y = bd["y"] + bd["height"] - 8
            await touch("touchStart", bd["x"] + bd["width"] - 6, y); await touch("touchMove", bd["x"] + bd["width"] - 160, y); await touch("touchEnd")
            await pg.wait_for_timeout(200)
            check(f"swipe left undoes on {vp[0]}x{vp[1]}", (await game(pg))["moves"] == before - 1)
            overflow = await pg.evaluate("""(() => { const w = innerWidth, h = innerHeight; return [...document.querySelectorAll('[data-card], .tool, .credit')]
                .filter(e => { const r = e.getBoundingClientRect(); return r.left < -1 || r.right > w + 1 || r.top < -1 || r.bottom > h + 1 }).length })()""")
            check(f"nothing off-screen at {vp[0]}x{vp[1]}", overflow == 0, overflow)
            await pg.screenshot(path=f"/tmp/shots/mid-{vp[0]}.png")
            await pg.context.close()

        # --- rapid clicking on the stock while cards are still flying ---
        for draw, mode in [(1, "draw1"), (3, "draw3")]:
            for spd in ["normal", "slow"]:
                pg = await boot(b, {"game": FX[mode]["session"]}, speed=spd)
                await pg.wait_for_timeout(2600)
                bx = await box(pg, '[data-slot="stock"]')
                for _ in range(14):
                    await pg.mouse.click(bx["x"] + bx["width"] / 2, bx["y"] + bx["height"] / 2)
                    await pg.wait_for_timeout(45)
                await pg.wait_for_timeout(700)
                g = await game(pg)
                check(f"14 rapid stock clicks = 14 moves (Draw {draw}, {spd})", g["moves"] == 14 and sum(len(f) for f in g["state"]["foundations"]) == 0, (g["moves"], g["state"]["foundations"]))
                await pg.context.close()

        # --- animation on: deal and flip ---
        pg = await boot(b, speed="normal")
        await pg.wait_for_timeout(2000)
        check("animated deal completes with all 52 cards", await pg.locator("[data-card]").count() == 52)
        await pg.context.close()
        await b.close()

    errs = [e for e in errors]
    check("no console errors or warnings", not errs, errs[:5])
    print(f"\n{sum(r for _, r in results)}/{len(results)} checks passed")
    return 0 if all(r for _, r in results) else 1

import os, urllib.request
# SOLITAIRE_CMD lets the same tests run against the Windows .exe.
cmd = os.environ["SOLITAIRE_CMD"].split() if os.environ.get("SOLITAIRE_CMD") else [sys.executable, str(ROOT / "release" / "solitaire.py")]
srv = subprocess.Popen(cmd + ["--no-browser", "--port", "47698"], stdout=subprocess.DEVNULL)
for _ in range(60):
    try: urllib.request.urlopen(URL + "whoami", timeout=1); break
    except Exception: time.sleep(0.5)
try: code = asyncio.run(main())
finally: srv.terminate()
sys.exit(code)
