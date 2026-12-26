"""CI only: start run.py like a new user would, then ask the running app for its page and a model result."""

import json
import subprocess
import sys
import time
import urllib.request

URL = "http://127.0.0.1:8787"


def png() -> bytes:
    import struct
    import zlib

    size = 64
    rows = b"".join(b"\0" + b"\x80\x80\x80" * size for _ in range(size))
    chunk = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    head = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", head) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


app = subprocess.Popen([sys.executable, "run.py", "--no-browser"])
try:
    for _ in range(900):
        if app.poll() is not None:
            raise SystemExit(f"run.py stopped early with code {app.returncode}")
        try:
            health = json.load(urllib.request.urlopen(f"{URL}/health", timeout=2))
            break
        except OSError:
            time.sleep(1)
    else:
        raise SystemExit("run.py never became ready")
    assert health["ready"] and health["depth"] and health["device_finder"], health
    page = urllib.request.urlopen(URL).read().decode()
    script = page.split('src="', 1)[1].split('"', 1)[0]
    kind = urllib.request.urlopen(URL + script).headers["content-type"]
    assert "javascript" in kind, kind
    for path in ("/v1/device", "/v1/matte", "/v1/depth"):
        urllib.request.urlopen(urllib.request.Request(URL + path, png(), {"Content-Type": "image/png"}), timeout=120).read()
    print("Conjure runs on this computer")
finally:
    app.terminate()
