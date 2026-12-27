"""Checks the desktop launcher (.py or .exe): page integrity, security, single instance, shutdown."""
import asyncio, os, pathlib, subprocess, sys, time, urllib.request, urllib.error
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
cmd = os.environ["SOLITAIRE_CMD"].split() if os.environ.get("SOLITAIRE_CMD") else [sys.executable, str(ROOT / "release" / "solitaire.py")]
out = os.environ.get("EXPORT_PATH", "/tmp/export.html")
ok = True
def check(n, c, d=""):
    global ok; ok &= bool(c); print(("PASS " if c else "FAIL ") + n, "" if c else d, flush=True)
def get(url, host=None):
    r = urllib.request.Request(url, headers={"Host": host} if host else {})
    try:
        with urllib.request.urlopen(r, timeout=5) as x: return x.status, x.read()
    except urllib.error.HTTPError as e: return e.code, e.read()
def up(port):
    for _ in range(80):
        try: get(f"http://127.0.0.1:{port}/whoami"); return True
        except Exception: time.sleep(0.25)
    return False

async def main():
    host_out = ("Z:" + out.replace("/", "\\")) if "exe" in " ".join(cmd).lower() else out
    pathlib.Path(out).unlink(missing_ok=True)
    quiet = dict(stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    subprocess.run(cmd + ["--export", host_out], timeout=90, **quiet)
    html = pathlib.Path(out).read_bytes()
    check("--export writes the game, byte-identical to the build", html == (ROOT / "dist" / "index.html").read_bytes())
    srv = subprocess.Popen(cmd + ["--no-browser"], **{**quiet, "stderr": subprocess.DEVNULL})
    check("starts on its fixed port", up(47652))
    u = "http://127.0.0.1:47652/"
    st, body = get(u); check("serves the game", st == 200 and b"Developed by CA Randal Rodrigues" in body)
    check("rejects a foreign Host header", get(u, "evil.example:47652")[0] == 403)
    check("no other files are exposed", get(u + "../solitaire.py")[0] == 404)
    second = subprocess.run(cmd + ["--no-browser"], timeout=90, **quiet)
    check("no start-up errors", b"Fatal" not in second.stderr, second.stderr[:300])
    check("a second copy hands over and exits", second.returncode == 0 and srv.poll() is None)
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(); errs = []
        pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        await pg.goto(u); await pg.wait_for_timeout(2000)
        await pg.reload(); await pg.wait_for_timeout(12000)
        check("stays running while the window is open (and after refresh)", srv.poll() is None)
        check("no console errors", not errs, errs)
        await b.close()
    t = time.time()
    try: srv.wait(timeout=30); check(f"exits by itself after the window closes ({time.time()-t:.0f}s)", True)
    except subprocess.TimeoutExpired: srv.kill(); check("exits by itself after the window closes", False)

asyncio.run(main()); print("ALL OK" if ok else "FAILURES"); sys.exit(0 if ok else 1)
