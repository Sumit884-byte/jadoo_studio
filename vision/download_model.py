#!/usr/bin/env python3
"""Fetch RMBG-1.4 ONNX into vision/models/ (local + Render image build).

Pass --depth to also fetch the experimental depth model (99MB). Render does not.
Pass --device to also fetch the phone finder (197MB). Render does not.
"""

from __future__ import annotations

import hashlib
import sys
import urllib.request
from pathlib import Path

MODEL_URL = (
    "https://huggingface.co/briaai/RMBG-1.4/resolve/main/onnx/model.onnx?download=true"
)
ROOT = Path(__file__).resolve().parent
DEST = ROOT / "models" / "rmbg14.onnx"
DEPTH_URL = (
    "https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/"
    "4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx/model.onnx"
)
DEPTH_DEST = ROOT / "models" / "depth_anything_v2_small.onnx"
HUB = "https://huggingface.co/onnx-community"
DETECTOR_URL = f"{HUB}/dfine_s_coco-ONNX/resolve/a3cf03147a9b86c78475139115c8ac142577352d/onnx"
OUTLINE_URL = f"{HUB}/sam2.1-hiera-tiny-ONNX/resolve/b9034919d2d898944252ac8984061e0efa48ed21/onnx"
DEVICE_DEST = ROOT / "models" / "finder"
# Saved name, address, SHA-256.
DEVICE_FILES = (
    ("detector.onnx", f"{DETECTOR_URL}/model.onnx",
     "cd8a49a945feda6d28c6304ae8ae85c2759ba1d78a5a83a22c5ce8db82ef7238"),
    ("vision_encoder.onnx", f"{OUTLINE_URL}/vision_encoder.onnx",
     "4f30aacd3aaefbca81a0b7fe4c1fc96345570ea0a6f80ced599493d1b3be2e8c"),
    ("vision_encoder.onnx_data", f"{OUTLINE_URL}/vision_encoder.onnx_data",
     "e83df9866a5afe68ea7f0f721f18f65137fc3acbf0da1c74e946d363e09c69cc"),
    ("prompt_encoder_mask_decoder.onnx", f"{OUTLINE_URL}/prompt_encoder_mask_decoder.onnx",
     "874414704c5d686db7d206a35f6e15d26563d50c8c4468fccc6739bd7e491dcf"),
    ("prompt_encoder_mask_decoder.onnx_data", f"{OUTLINE_URL}/prompt_encoder_mask_decoder.onnx_data",
     "e9874d900dd4134ed60eab1e97910327c2419e0b2954485d8fd6e7f1a1470f47"),
)


def fetch(url: str, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size > 1_000_000:
        print(f"already have {dest} ({dest.stat().st_size} bytes)")
        return
    print(f"downloading {url}")
    part = dest.with_name(f"{dest.name}.part")
    urllib.request.urlretrieve(url, part)
    part.replace(dest)
    print(f"wrote {dest} ({dest.stat().st_size} bytes)")


def fetch_device() -> None:
    DEVICE_DEST.mkdir(parents=True, exist_ok=True)
    for name, url, wanted in DEVICE_FILES:
        dest = DEVICE_DEST / name
        if dest.exists():
            print(f"already have {dest}")
            continue
        # A cut-off download must not look finished.
        part = dest.with_name(f"{name}.part")
        print(f"downloading {url}")
        urllib.request.urlretrieve(url, part)
        if hashlib.sha256(part.read_bytes()).hexdigest() != wanted:
            raise SystemExit(f"{part} is damaged. Run this again.")
        part.replace(dest)


def main() -> None:
    fetch(MODEL_URL, DEST)
    if "--depth" in sys.argv[1:]:
        fetch(DEPTH_URL, DEPTH_DEST)
    if "--device" in sys.argv[1:]:
        fetch_device()


if __name__ == "__main__":
    main()
