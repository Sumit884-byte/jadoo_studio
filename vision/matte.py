from __future__ import annotations

from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image

# Official briaai/RMBG-1.4 ONNX is fixed 1×3×1024×1024.
INPUT_SIZE = 1024
MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)
MODEL_PATH = Path(__file__).resolve().parent / "models" / "rmbg14.onnx"


def load_session(path: Path = MODEL_PATH) -> ort.InferenceSession:
    if not path.exists():
        raise FileNotFoundError(f"Missing {path}. Run python download_model.py")
    opts = ort.SessionOptions()
    opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    return ort.InferenceSession(
        str(path),
        sess_options=opts,
        providers=["CPUExecutionProvider"],
    )


def preprocess(image: Image.Image, size: int = INPUT_SIZE) -> np.ndarray:
    rgb = image.convert("RGB").resize((size, size), Image.BILINEAR)
    arr = np.asarray(rgb, dtype=np.float32) / 255.0
    arr = (arr - MEAN) / STD
    return np.transpose(arr, (2, 0, 1))[None]


def postprocess(raw: np.ndarray, width: int, height: int) -> Image.Image:
    matte = np.squeeze(raw).astype(np.float32)
    lo = float(matte.min())
    hi = float(matte.max())
    matte = (matte - lo) / (hi - lo + 1e-8)
    pixels = (np.clip(matte, 0, 1) * 255).astype(np.uint8)
    return Image.fromarray(pixels, mode="L").resize((width, height), Image.BILINEAR)


def session_input_size(session: ort.InferenceSession) -> int:
    shape = session.get_inputs()[0].shape
    height = shape[2] if len(shape) > 2 else INPUT_SIZE
    return int(height) if isinstance(height, int) else INPUT_SIZE


def infer_matte(session: ort.InferenceSession, image: Image.Image) -> Image.Image:
    width, height = image.size
    batch = preprocess(image, size=session_input_size(session))
    name = session.get_inputs()[0].name
    raw = session.run(None, {name: batch})[0]
    return postprocess(raw, width, height)
