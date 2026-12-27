#!/usr/bin/env python3
"""
Classic Solitaire (Klondike)
Developed by CA Randal Rodrigues

Run:   python solitaire.py
Needs only Python 3.8+ (standard library). The complete game is embedded in this file;
it is served on this computer only (127.0.0.1) and opened in an app window.

Options:  --no-browser   start the game server without opening a window
          --port N       use a particular port
          --export FILE  write the game out as a stand-alone HTML file
          --version
"""
import argparse
import base64
import gzip
import http.server
import os
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser

__author__ = "CA Randal Rodrigues"
__version__ = "1.0.0"
APP_ID = "randal-solitaire"
# A fixed port keeps the browser's saved statistics (they belong to the address).
PORTS = (47652, 47653, 47654)
IDLE_AFTER_CLOSE = 8      # seconds without a window before the program exits
IDLE_NEVER_OPENED = 300

_PAYLOAD = """__PAYLOAD__"""


def game_html() -> bytes:
    return gzip.decompress(base64.b64decode(_PAYLOAD))


class State:
    lock = threading.Lock()
    windows = 0
    ever = False
    changed = time.monotonic()
    stopping = threading.Event()

    @classmethod
    def window(cls, delta):
        with cls.lock:
            cls.windows += delta
            cls.ever = True
            cls.changed = time.monotonic()


class Handler(http.server.BaseHTTPRequestHandler):
    page = b""

    def log_message(self, *args):
        pass  # a windowed .exe has no console

    def _send(self, code, body, kind):
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        port = self.server.server_address[1]
        if self.headers.get("Host") not in ("127.0.0.1:%d" % port, "localhost:%d" % port):
            return self._send(403, b"forbidden", "text/plain")
        path = self.path.split("?")[0]
        if path in ("/", "/index.html"):
            return self._send(200, self.page, "text/html; charset=utf-8")
        if path == "/whoami":
            return self._send(200, APP_ID.encode(), "text/plain")
        if path == "/live":
            return self._live()
        return self._send(404, b"not found", "text/plain")

    def _live(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        State.window(+1)
        try:
            self.wfile.write(b"retry: 1000\n\n")
            while not State.stopping.wait(1.0):
                self.wfile.write(b": ping\n\n")
                self.wfile.flush()
        except OSError:
            pass  # the window was closed
        finally:
            State.window(-1)


class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True
    # On Windows "reuse address" would let two copies share one port.
    allow_reuse_address = os.name != "nt"

    def handle_error(self, request, client_address):
        pass


def already_running(port) -> bool:
    try:
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open("http://127.0.0.1:%d/whoami" % port, timeout=1.5) as r:
            return r.read().decode() == APP_ID
    except Exception:
        return False


def data_dir() -> str:
    root = os.environ.get("LOCALAPPDATA") or os.path.join(os.path.expanduser("~"), ".local", "share")
    return os.path.join(root, "RandalSolitaire")


def find_app_browser():
    """Edge or Chrome can show the game in its own window without tabs or address bar."""
    found = []
    if os.name == "nt":
        roots = [os.environ.get(v) for v in ("PROGRAMFILES(X86)", "PROGRAMFILES", "LOCALAPPDATA")]
        for root in filter(None, roots):
            found += [os.path.join(root, "Microsoft", "Edge", "Application", "msedge.exe"),
                      os.path.join(root, "Google", "Chrome", "Application", "chrome.exe")]
    elif sys.platform == "darwin":
        found += ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
                  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"]
    else:
        found += [shutil.which(n) for n in ("google-chrome", "chromium", "chromium-browser", "microsoft-edge")]
    return next((p for p in found if p and os.path.isfile(p)), None)


def open_window(url):
    exe = find_app_browser()
    if exe:
        try:
            subprocess.Popen([exe, "--app=" + url, "--user-data-dir=" + os.path.join(data_dir(), "profile"),
                              "--no-first-run", "--no-default-browser-check", "--window-size=1280,860"],
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return True
        except OSError:
            pass
    try:
        return webbrowser.open(url)
    except Exception:
        return False


def say(message, popup=False):
    if sys.stdout:
        print(message, flush=True)
    if popup and os.name == "nt":
        import ctypes
        ctypes.windll.user32.MessageBoxW(None, message, "Classic Solitaire - CA Randal Rodrigues", 0x40)


def watchdog(server):
    while not State.stopping.wait(1.0):
        with State.lock:
            quiet = time.monotonic() - State.changed
            empty, ever = State.windows <= 0, State.ever
        if empty and quiet > (IDLE_AFTER_CLOSE if ever else IDLE_NEVER_OPENED):
            State.stopping.set()
            server.shutdown()


def main(argv=None):
    ap = argparse.ArgumentParser(description="Classic Solitaire - Developed by CA Randal Rodrigues")
    ap.add_argument("--no-browser", action="store_true")
    ap.add_argument("--port", type=int)
    ap.add_argument("--export", metavar="FILE")
    ap.add_argument("--version", action="store_true")
    args = ap.parse_args(argv)
    if args.version:
        say("Classic Solitaire %s - Developed by %s" % (__version__, __author__))
        return 0
    if args.export:
        with open(args.export, "wb") as f:
            f.write(game_html())
        say("Saved " + args.export)
        return 0

    Handler.page = game_html().replace(b"<head>", b"<head><script>window.__LAUNCHER__=true</script>", 1)
    server = None
    for port in ((args.port,) if args.port else PORTS):
        if already_running(port):
            say("The game is already running; opening another window.")
            if not args.no_browser:
                open_window("http://127.0.0.1:%d/" % port)
            return 0
        try:
            server = Server(("127.0.0.1", port), Handler)
            break
        except OSError:
            continue
    if server is None:
        say("Could not start: the ports used by the game are busy. Restart the computer and try again.", popup=True)
        return 1

    url = "http://127.0.0.1:%d/" % server.server_address[1]
    say("Classic Solitaire - Developed by CA Randal Rodrigues\nPlaying at " + url + "  (Ctrl+C to quit)")
    threading.Thread(target=watchdog, args=(server,), daemon=True).start()
    if not args.no_browser and not open_window(url):
        threading.Thread(target=say, args=("Open this address in your web browser:\n" + url, True), daemon=True).start()
    try:
        server.serve_forever(poll_interval=0.3)
    except KeyboardInterrupt:
        pass
    finally:
        State.stopping.set()
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
