"""Embeds dist/index.html into launcher.py, producing release/solitaire.py."""
import base64, gzip, pathlib, textwrap
root = pathlib.Path(__file__).parent
html = (root / "dist" / "index.html").read_bytes()
payload = "\n".join(textwrap.wrap(base64.b64encode(gzip.compress(html, 9, mtime=0)).decode(), 100))
src = (root / "launcher.py").read_text(encoding="utf-8").replace('"""__PAYLOAD__"""', '"""\n' + payload + '\n"""')
(root / "release").mkdir(exist_ok=True)
(root / "release" / "solitaire.py").write_text(src, encoding="utf-8", newline="\n")
print("release/solitaire.py", len(src), "bytes")
