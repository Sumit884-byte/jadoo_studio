"""Relative depth (Depth Anything V2 Small, Apache-2.0). Bigger = nearer.

Values are relative inverse depth, not metres, and are only comparable within one frame.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image

from device import MEAN, STD

PATCH = 14
DEFAULT_SHORT_SIDE = 252
DEPTH_MODEL_PATH = Path(__file__).resolve().parent / "models" / "depth_anything_v2_small.onnx"


def load_depth_session(path: Path = DEPTH_MODEL_PATH) -> ort.InferenceSession:
    if not path.exists():
        raise FileNotFoundError(f"Missing {path}. Run python download_model.py --depth")
    return ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])


def depth_input_size(width: int, height: int, short_side: int) -> tuple[int, int]:
    """Keep the aspect ratio, with both sides a multiple of the ViT patch."""
    scale = short_side / min(width, height)
    return (
        max(PATCH, round(width * scale / PATCH) * PATCH),
        max(PATCH, round(height * scale / PATCH) * PATCH),
    )


def infer_depth(
    session: ort.InferenceSession, image: Image.Image, short_side: int = DEFAULT_SHORT_SIDE
) -> np.ndarray:
    """Raw relative inverse depth at model resolution (float32, H×W)."""
    size = depth_input_size(*image.size, short_side)
    rgb = image.convert("RGB").resize(size, Image.BICUBIC)
    arr = (np.asarray(rgb, dtype=np.float32) / 255.0 - MEAN) / STD
    batch = np.transpose(arr, (2, 0, 1))[None]
    return session.run(None, {session.get_inputs()[0].name: batch})[0][0]


def depth_to_png16(depth: np.ndarray) -> Image.Image:
    """Stretch one frame to 16 bits; 8 bits is too coarse to separate fingers."""
    lo, hi = float(depth.min()), float(depth.max())
    scaled = (depth - lo) / (hi - lo + 1e-8) * 65535
    return Image.fromarray(scaled.astype(np.uint16))
