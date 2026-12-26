#!/usr/bin/env python3
"""Set up and open Conjure on Windows, Linux or macOS: python run.py

The first run downloads packages and about 470MB of models. After that it works offline.
Needs Python 3.10 to 3.13, and Node.js the first time to build the studio.
"""

from __future__ import annotations

import hashlib
import os
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.request
import venv
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
VISION = ROOT / "vision"
DESKTOP = ROOT / "desktop"
VENV = VISION / ".venv"
PYTHON = VENV / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
PORT = 8787
URL = f"http://127.0.0.1:{PORT}"


def step(text: str) -> None:
    print(f"\n> {text}", flush=True)


def run(command: list[str], cwd: Path) -> None:
    if subprocess.run(command, cwd=cwd).returncode != 0:
        raise SystemExit("That step failed. The reason is in the lines above.")


def prepare_python() -> None:
    wanted = hashlib.sha256((VISION / "requirements.txt").read_bytes()).hexdigest()
    stamp = VENV / "conjure-requirements.txt"
    if PYTHON.exists() and stamp.exists() and stamp.read_text() == wanted:
        return
    if not PYTHON.exists():
        if not (3, 10) <= sys.version_info[:2] <= (3, 13):
            raise SystemExit("Conjure needs Python 3.10 to 3.13. Get one from https://www.python.org/downloads/")
        step("Making a private Python environment")
        venv.create(VENV, with_pip=True)
    step("Installing the vision packages")
    run([str(PYTHON), "-m", "pip", "install", "-r", "requirements.txt"], VISION)
    stamp.write_text(wanted)


def studio_is_fresh() -> bool:
    built = DESKTOP / "dist" / "index.html"
    if not built.exists():
        return False
    sources = [DESKTOP / "index.html", DESKTOP / "package-lock.json"]
    for folder in ("src", "public"):
        sources += [p for p in (DESKTOP / folder).rglob("*") if p.is_file()]
    return max(p.stat().st_mtime for p in sources) <= built.stat().st_mtime


def prepare_studio() -> None:
    if studio_is_fresh():
        return
    # On Windows npm is npm.cmd, which only runs when given its full path.
    npm = shutil.which("npm")
    if npm is None:
        raise SystemExit("Building the studio needs Node.js. Get it from https://nodejs.org/")
    step("Building the studio")
    if not (DESKTOP / "node_modules").exists():
        run([npm, "ci"], DESKTOP)
    run([npm, "run", "build"], DESKTOP)


def port_in_use() -> bool:
    with socket.socket() as probe:
        probe.settimeout(1)
        return probe.connect_ex(("127.0.0.1", PORT)) == 0


def open_when_ready() -> None:
    direct = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    for _ in range(120):
        try:
            direct.open(f"{URL}/health", timeout=2)
        except OSError:
            time.sleep(0.5)
            continue
        print(f"\nConjure is running at {URL}\nUse Chrome or Edge. Press Ctrl+C here to stop.", flush=True)
        if "--no-browser" not in sys.argv:
            webbrowser.open(URL)
        return


def main() -> None:
    if port_in_use():
        raise SystemExit(f"Something is already using port {PORT}. Close the other Conjure window first.")
    prepare_python()
    step("Checking the models")
    run([str(PYTHON), "download_model.py", "--depth", "--device"], VISION)
    prepare_studio()
    threading.Thread(target=open_when_ready, daemon=True).start()
    # Stopping this script must also stop the service it started.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    service = subprocess.Popen(
        [str(PYTHON), "-m", "uvicorn", "app:app", "--host", "127.0.0.1", "--port", str(PORT), "--log-level", "warning"],
        cwd=VISION,
    )
    try:
        service.wait()
    except KeyboardInterrupt:
        pass
    finally:
        service.terminate()
        service.wait()


if __name__ == "__main__":
    main()
