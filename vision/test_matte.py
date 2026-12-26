import io

import app as service
import numpy as np
from fastapi.testclient import TestClient
from matte import infer_matte, pick_people, to_matte
from PIL import Image


class Session:
    def __init__(self, *outputs: np.ndarray) -> None:
        self.outputs = list(outputs)

    def run(self, names: list[str], feeds: dict[str, np.ndarray]) -> list[np.ndarray]:
        return self.outputs


class Model:
    """Stands in for the real models: one candidate whose outline is the left half of the frame."""

    def __init__(self, person_logit: float) -> None:
        logits = np.full((1, 1, 80), -9.0, np.float32)
        logits[0, 0, 0] = person_logit
        self.detector = Session(logits, np.array([[[0.5, 0.5, 1.0, 1.0]]], np.float32))
        self.encoder = Session(*[np.zeros(1, np.float32)] * 3)
        mask = np.full((1, 1, 1, 256, 256), -20.0, np.float32)
        mask[..., :128] = 20.0
        self.decoder = Session(np.ones((1, 1, 1), np.float32), mask)


def test_people_are_ranked_and_capped() -> None:
    scores = np.zeros((6, 80))
    scores[:, 0] = [0.1, 0.5, 0.9, 0.4, 0.7, 0.29]
    assert pick_people(scores).tolist() == [2, 4, 1]


def test_matte_joins_people_and_keeps_soft_edges() -> None:
    matte = np.asarray(to_matte([np.array([[-500.0, 0.0]]), np.array([[500.0, -500.0]])]))
    assert matte.tolist() == [[255, 128]]


def test_cutout_matches_the_frame() -> None:
    matte = infer_matte(Model(5), Image.new("RGB", (320, 180)))
    assert matte is not None and matte.mode == "L" and matte.size == (320, 180)
    pixels = np.asarray(matte)
    assert pixels[:, :150].min() == 255 and pixels[:, 170:].max() == 0


def test_service_says_when_nobody_is_there(monkeypatch) -> None:
    frame = io.BytesIO()
    Image.new("RGB", (64, 64)).save(frame, "PNG")
    client = TestClient(service.app)
    monkeypatch.setattr(service, "device_model", lambda: Model(-9))
    empty = client.post("/v1/matte", content=frame.getvalue())
    assert empty.status_code == 204 and empty.content == b""
    monkeypatch.setattr(service, "device_model", lambda: Model(5))
    found = client.post("/v1/matte", content=frame.getvalue())
    assert found.status_code == 200 and Image.open(io.BytesIO(found.content)).size == (64, 64)
