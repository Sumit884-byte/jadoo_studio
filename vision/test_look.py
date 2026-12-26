import base64
import io
import json
import urllib.error

import look
import pytest
from fastapi.testclient import TestClient
from PIL import Image

NOW = {"brightness": 1.0, "reflections": 0.35, "roundness": 0.14, "cover": 0.01}


def answer(content: str) -> dict:
    return {"choices": [{"message": {"content": content}}]}


def frame() -> str:
    out = io.BytesIO()
    Image.new("RGB", (64, 48), (90, 80, 70)).save(out, format="JPEG")
    return base64.b64encode(out.getvalue()).decode()


@pytest.fixture
def client(monkeypatch):
    from app import app

    monkeypatch.setenv("NEBIUS_API_KEY", "test-key")
    return TestClient(app)


def test_values_are_held_inside_the_slider_ranges() -> None:
    got = look.read_answer(answer(json.dumps({**NOW, "brightness": 9, "cover": -1, "reason": "Warmer."})))
    assert got["look"]["brightness"] == 1.6
    assert got["look"]["cover"] == 0.0
    assert got["reason"] == "Warmer."


def test_fenced_answers_are_read() -> None:
    assert look.read_answer(answer(f"```json\n{json.dumps({**NOW, 'reason': 'x'})}\n```"))["look"] == NOW


@pytest.mark.parametrize("text", [None, "", "no json", "{}", json.dumps({**NOW, "cover": "wide"}), json.dumps({**NOW, "cover": True})])
def test_unusable_answers_are_refused(text) -> None:
    with pytest.raises(look.LookError):
        look.read_answer(answer(text))


def test_it_calls_nebius_with_the_picture_and_the_key(client, monkeypatch) -> None:
    sent = {}

    def fake(request, timeout):
        sent.update(url=request.full_url, auth=request.get_header("Authorization"), body=json.loads(request.data))
        return io.BytesIO(json.dumps(answer(json.dumps({**NOW, "brightness": 0.8, "reason": "Darker."}))).encode())

    monkeypatch.setattr(look.urllib.request, "urlopen", fake)
    res = client.post("/v1/look", json={"image": frame(), "wish": "moody", "look": NOW})
    assert res.status_code == 200 and res.json()["look"]["brightness"] == 0.8
    assert sent["url"].startswith("https://api.tokenfactory.nebius.com/")
    assert sent["auth"] == "Bearer test-key"
    parts = sent["body"]["messages"][1]["content"]
    assert "moody" in parts[0]["text"] and parts[1]["image_url"]["url"].startswith("data:image/jpeg;base64,")


def test_other_websites_cannot_spend_the_key(client, monkeypatch) -> None:
    monkeypatch.setattr(look.urllib.request, "urlopen", lambda *a, **k: pytest.fail("must not be called"))
    body = {"image": frame(), "wish": "", "look": NOW}
    for origin in ("https://example.com", "null", "http://localhost.example.com"):
        assert client.post("/v1/look", json=body, headers={"Origin": origin}).status_code == 403


def test_off_without_a_key(client, monkeypatch) -> None:
    monkeypatch.delenv("NEBIUS_API_KEY")
    assert client.get("/health").json()["look_assistant"] is False
    assert client.post("/v1/look", json={"image": frame(), "wish": "", "look": NOW}).status_code == 503


def test_nebius_errors_are_explained_without_the_key(client, monkeypatch) -> None:
    def fail(request, timeout):
        raise urllib.error.HTTPError(request.full_url, 401, "no", {}, None)

    monkeypatch.setattr(look.urllib.request, "urlopen", fail)
    res = client.post("/v1/look", json={"image": frame(), "wish": "", "look": NOW})
    assert res.status_code == 502
    assert "API key" in res.json()["detail"] and "test-key" not in res.text
