#!/usr/bin/env python3
"""Fetch RMBG-1.4 ONNX into vision/models/ (local + Render image build)."""

from __future__ import annotations

import urllib.request
from pathlib import Path

MODEL_URL = (
    "https://huggingface.co/briaai/RMBG-1.4/resolve/main/onnx/model.onnx?download=true"
)
ROOT = Path(__file__).resolve().parent
DEST = ROOT / "models" / "rmbg14.onnx"


def main() -> None:
    DEST.parent.mkdir(parents=True, exist_ok=True)
    if DEST.exists() and DEST.stat().st_size > 1_000_000:
        print(f"already have {DEST} ({DEST.stat().st_size} bytes)")
        return
    print(f"downloading {MODEL_URL}")
    urllib.request.urlretrieve(MODEL_URL, DEST)
    print(f"wrote {DEST} ({DEST.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
