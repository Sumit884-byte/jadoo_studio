"""Cut the hand and person out of a frame, reusing the phone finder's two models (Apache-2.0)."""

from __future__ import annotations

import numpy as np
from PIL import Image

from device import MIN_PERSON, PERSON, DeviceModel, detect, look_at, outline

MAX_PEOPLE = 3


def pick_people(scores: np.ndarray) -> np.ndarray:
    """Candidates that look like a person, most certain first. A lone hand counts as one."""
    people = np.flatnonzero(scores[:, PERSON] >= MIN_PERSON)
    return people[np.argsort(-scores[people, PERSON])][:MAX_PEOPLE]


def to_matte(outlines: list[np.ndarray]) -> Image.Image:
    """Soft-edged greyscale cutout, white where anyone is."""
    strongest = np.clip(np.max(outlines, axis=0), -30, 30)
    return Image.fromarray((255 / (1 + np.exp(-strongest))).round().astype(np.uint8))


def infer_matte(model: DeviceModel, image: Image.Image) -> Image.Image | None:
    """None when nobody is found, so the caller can fall back to another method."""
    image = image.convert("RGB")
    scores, boxes = detect(model, image)
    people = pick_people(scores)
    if len(people) == 0:
        return None
    seen = look_at(model, image)
    return to_matte([outline(model, seen, boxes[i], image.size) for i in people])
