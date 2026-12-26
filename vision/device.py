"""Find the held phone's four corners. Runs on any processor, no GPU needed.

D-FINE spots the phone and the person, then SAM 2.1 tiny outlines both. Both are Apache-2.0.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image

DEVICE_MODEL_DIR = Path(__file__).resolve().parent / "models" / "finder"
DEVICE_FILES = (
    "detector.onnx",
    "vision_encoder.onnx",
    "vision_encoder.onnx_data",
    "prompt_encoder_mask_decoder.onnx",
    "prompt_encoder_mask_decoder.onnx_data",
)
# How the outline and depth models expect colours to be scaled.
MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)
DETECT_SIZE = 640
OUTLINE_SIZE = 1024
# COCO classes. A hand holding a phone is found as part of a person.
PERSON, PHONE = 0, 67
MIN_SCORE = 0.5
MIN_PERSON = 0.3
# A phone or tablet, allowing for tilt. Anything longer is a bad outline.
MAX_ASPECT = 4.0
# Perspective makes facing sides differ a little. More means a covered corner was guessed wrong.
MAX_TAPER = 1.5
# How much of the box must be phone, or a hand in front of it.
MIN_FILLED = 0.93


@dataclass
class DeviceHit:
    score: float
    quad: list[list[float]]
    """Top-left, top-right, bottom-right, bottom-left, as fractions of the frame."""


@dataclass
class DeviceModel:
    detector: ort.InferenceSession
    encoder: ort.InferenceSession
    decoder: ort.InferenceSession


def device_ready() -> bool:
    return all((DEVICE_MODEL_DIR / name).exists() for name in DEVICE_FILES)


def load_device_model(folder: Path = DEVICE_MODEL_DIR) -> DeviceModel:
    if not all((folder / name).exists() for name in DEVICE_FILES):
        raise FileNotFoundError(f"Missing files in {folder}. Run python download_model.py")

    def open_model(name: str) -> ort.InferenceSession:
        return ort.InferenceSession(str(folder / name), providers=["CPUExecutionProvider"])

    return DeviceModel(
        open_model("detector.onnx"),
        open_model("vision_encoder.onnx"),
        open_model("prompt_encoder_mask_decoder.onnx"),
    )


def _cross(a: np.ndarray, b: np.ndarray) -> float:
    return float(a[0] * b[1] - a[1] * b[0])


def _meet(p: np.ndarray, d: np.ndarray, q: np.ndarray, e: np.ndarray) -> np.ndarray | None:
    k = _cross(d, e)
    if abs(k) < 1e-6 * float(np.linalg.norm(d) * np.linalg.norm(e)):
        return None
    return p + d * (_cross(q - p, e) / k)


def _four_sides(hull: np.ndarray) -> np.ndarray | None:
    """Drop the hull edge whose neighbours close the gap most cheaply, until four are left."""
    pts = [p for p in hull.astype(np.float64)]
    while len(pts) > 4:
        best: tuple[float, int, np.ndarray] | None = None
        n = len(pts)
        for i in range(n):
            a, b, c, d = pts[i - 1], pts[i], pts[(i + 1) % n], pts[(i + 2) % n]
            x = _meet(a, b - a, d, c - d)
            # The neighbours must meet beyond the edge, not behind it.
            if x is None or np.dot(x - b, b - a) < 0 or np.dot(x - c, c - d) < 0:
                continue
            added = abs(_cross(c - b, x - b)) / 2
            if best is None or added < best[0]:
                best = (added, i, x)
        if best is None:
            return None
        _, i, x = best
        pts[i] = x
        del pts[(i + 1) % n]
    return np.array(pts) if len(pts) == 4 else None


def _refine(quad: np.ndarray, edge: np.ndarray, hand: np.ndarray) -> np.ndarray:
    """Refit each side to the outline's straight middle, ignoring edges made by fingers."""
    size = float(np.linalg.norm(quad - np.roll(quad, -1, axis=0), axis=1).min())
    lines: list[tuple[np.ndarray, np.ndarray]] = []
    for i in range(4):
        a, b = quad[i], quad[(i + 1) % 4]
        length = float(np.linalg.norm(b - a))
        d = (b - a) / max(length, 1e-6)
        rel = edge - a
        along = rel[:, 0] * d[0] + rel[:, 1] * d[1]
        off = rel[:, 1] * d[0] - rel[:, 0] * d[1]
        use = (along > 0.15 * length) & (along < 0.85 * length) & (np.abs(off) < 0.05 * size)
        pts = edge[use]
        pts = pts[~hand[pts[:, 1].astype(int), pts[:, 0].astype(int)]]
        span = np.ptp(along[use]) if use.any() else 0.0
        if len(pts) < 12 or span < 0.3 * length:
            lines.append((a, d))
            continue
        for _ in range(4):
            mid = pts.mean(axis=0)
            axis = np.linalg.svd(pts - mid, full_matrices=False)[2][0]
            err = np.abs((pts - mid) @ np.array([-axis[1], axis[0]]))
            keep = err <= max(1.0, 2.0 * float(np.median(err)))
            if keep.all() or keep.sum() < 12:
                break
            pts = pts[keep]
        # A fit that swings away from the first guess followed something other than the phone.
        lines.append((mid, axis) if abs(float(axis @ d)) > 0.985 else (a, d))
    out = []
    for i in range(4):
        x = _meet(*lines[i - 1], *lines[i])
        out.append(quad[i] if x is None or np.linalg.norm(x - quad[i]) > 0.25 * size else x)
    return np.array(out)


def order_corners(quad: np.ndarray) -> np.ndarray:
    """Clockwise from the phone's own top-left, taking the higher short side as its top."""
    c = quad.mean(axis=0)
    q = quad[np.argsort(np.arctan2(quad[:, 1] - c[1], quad[:, 0] - c[0]))]
    side = np.linalg.norm(np.roll(q, -1, axis=0) - q, axis=1)
    first = 0 if side[0] + side[2] <= side[1] + side[3] else 1
    a, b = (first, first + 2)
    mid = [(q[i] + q[(i + 1) % 4]) / 2 for i in (a, b)]
    if abs(mid[0][1] - mid[1][1]) >= abs(mid[0][0] - mid[1][0]):
        top = a if mid[0][1] <= mid[1][1] else b
    else:
        top = a if mid[0][0] <= mid[1][0] else b
    return np.roll(q, -top, axis=0)


def fit_corners(mask: np.ndarray, hand: np.ndarray | None = None) -> np.ndarray | None:
    """Outer corners of a flat rounded rectangle, from its mask. Fingers may cover parts of it."""
    import cv2

    solid = mask.astype(np.uint8)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(solid)
    if count < 2:
        return None
    areas = stats[1:, cv2.CC_STAT_AREA]
    # Fingers can cut the phone into pieces; specks are noise.
    keep = np.flatnonzero(areas >= max(60, 0.04 * areas.max())) + 1
    if len(keep) == 0:
        return None
    solid = np.isin(labels, keep).astype(np.uint8)
    outlines, _ = cv2.findContours(solid, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    edge = np.concatenate(outlines)[:, 0, :]
    hull = cv2.convexHull(edge)[:, 0, :]
    if len(hull) < 4:
        return None
    quad = _four_sides(hull)
    if quad is None:
        return None
    near_hand = np.zeros(mask.shape, bool)
    if hand is not None and hand.any():
        reach = max(3, round(np.sqrt(solid.sum()) * 0.02))
        near_hand = cv2.dilate(hand.astype(np.uint8), np.ones((reach * 2 + 1,) * 2, np.uint8)) > 0
    quad = order_corners(_refine(quad, edge.astype(np.float64), near_hand))
    if _cut_by_frame(quad, edge, mask.shape):
        return None
    return quad if _believable(quad, solid > 0, hand) else None


def _cut_by_frame(quad: np.ndarray, edge: np.ndarray, shape: tuple[int, ...]) -> bool:
    """True when a side is really the edge of the picture, with the phone running past it."""
    height, width = shape[:2]
    border = (edge[:, 0] <= 1) | (edge[:, 1] <= 1) | (edge[:, 0] >= width - 2) | (edge[:, 1] >= height - 2)
    if not border.any():
        return False
    for i in range(4):
        a, b = quad[i], quad[(i + 1) % 4]
        length = max(float(np.linalg.norm(b - a)), 1e-6)
        d = (b - a) / length
        rel = edge - a
        along = rel[:, 0] * d[0] + rel[:, 1] * d[1]
        off = np.abs(rel[:, 1] * d[0] - rel[:, 0] * d[1])
        on_side = (off < 0.03 * length + 2) & (along > 0) & (along < length)
        if on_side.any() and border[on_side].mean() > 0.3:
            return True
    return False


def _believable(quad: np.ndarray, phone: np.ndarray, hand: np.ndarray | None) -> bool:
    import cv2

    side = np.linalg.norm(np.roll(quad, -1, axis=0) - quad, axis=1)
    if side.min() < 8 or side.max() / side.min() > MAX_ASPECT:
        return False
    if any(max(side[i], side[i + 2]) / min(side[i], side[i + 2]) > MAX_TAPER for i in (0, 1)):
        return False
    box = np.zeros(phone.shape, np.uint8)
    cv2.fillConvexPoly(box, quad.round().astype(np.int32), 1)
    covered = phone if hand is None else phone | hand
    return bool(covered[box > 0].mean() >= MIN_FILLED)


def detect(model: DeviceModel, image: Image.Image) -> tuple[np.ndarray, np.ndarray]:
    """Class scores and corner boxes (fractions of the frame) for every candidate."""
    rgb = image.resize((DETECT_SIZE, DETECT_SIZE), Image.BILINEAR)
    batch = np.asarray(rgb, dtype=np.float32).transpose(2, 0, 1)[None] / 255.0
    logits, boxes = model.detector.run(["logits", "pred_boxes"], {"pixel_values": batch})
    center, size = boxes[0][:, :2], boxes[0][:, 2:]
    return 1 / (1 + np.exp(-logits[0])), np.concatenate([center - size / 2, center + size / 2], axis=1)


def look_at(model: DeviceModel, image: Image.Image) -> dict[str, np.ndarray]:
    """What the outline model sees. Slow, so do it once per frame and reuse it for every box."""
    rgb = image.resize((OUTLINE_SIZE, OUTLINE_SIZE), Image.BILINEAR)
    batch = (np.asarray(rgb, dtype=np.float32) / 255.0 - MEAN) / STD
    names = [f"image_embeddings.{i}" for i in range(3)]
    return dict(zip(names, model.encoder.run(names, {"pixel_values": batch.transpose(2, 0, 1)[None]})))


def outline(model: DeviceModel, seen: dict[str, np.ndarray], box: np.ndarray, size: tuple[int, int]) -> np.ndarray:
    """How strongly each pixel belongs to the thing in the box. Above zero is inside."""
    import cv2

    scores, masks = model.decoder.run(
        ["iou_scores", "pred_masks"],
        {
            "input_points": np.zeros((1, 1, 0, 2), np.float32),
            "input_labels": np.zeros((1, 1, 0), np.int64),
            "input_boxes": (box * OUTLINE_SIZE).astype(np.float32)[None, None],
            **seen,
        },
    )
    best = masks[0, 0, int(scores[0, 0].argmax())]
    return cv2.resize(best, size, interpolation=cv2.INTER_LINEAR)


def _fill_holes(mask: np.ndarray) -> np.ndarray:
    """A bright button on the screen can be left out of the outline. Nothing real is that shape."""
    import cv2

    outlines, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    full = np.zeros(mask.shape, np.uint8)
    cv2.drawContours(full, outlines, -1, 1, cv2.FILLED)
    return full > 0


def find_masks(model: DeviceModel, image: Image.Image) -> tuple[np.ndarray, np.ndarray, float] | None:
    """Phone mask, hand mask and phone score. The most certain phone wins, bigger breaks ties."""
    image = image.convert("RGB")
    scores, boxes = detect(model, image)
    area = np.prod(np.clip(boxes[:, 2:] - boxes[:, :2], 0, None), axis=1)
    phones = np.flatnonzero(scores[:, PHONE] >= MIN_SCORE)
    if len(phones) == 0:
        return None
    pick = phones[int(np.argmax(scores[phones, PHONE] * np.sqrt(area[phones])))]

    seen = look_at(model, image)
    phone = outline(model, seen, boxes[pick], image.size) > 0

    hand = np.zeros_like(phone)
    people = np.flatnonzero(scores[:, PERSON] >= MIN_PERSON)
    # Only people who overlap the phone can be covering it.
    low = np.maximum(boxes[people, :2], boxes[pick, :2])
    high = np.minimum(boxes[people, 2:], boxes[pick, 2:])
    people = people[(high > low).all(axis=1)]
    for i in people[np.argsort(-scores[people, PERSON])][:3]:
        hand |= outline(model, seen, boxes[i], image.size) > 0
    hand &= ~phone
    phone = _fill_holes(phone) & ~hand
    return phone, hand, float(scores[pick, PHONE])


def find_device(model: DeviceModel, image: Image.Image) -> DeviceHit | None:
    masks = find_masks(model, image)
    if masks is None:
        return None
    phone, hand, score = masks
    quad = fit_corners(phone, hand)
    if quad is None:
        return None
    return DeviceHit(score=score, quad=(quad / np.array(image.size)).tolist())
