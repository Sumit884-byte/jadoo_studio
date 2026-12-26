"""Optional look assistant: a vision model on Nebius Token Factory tunes the swap from a description.

This is the only part of Conjure that sends a picture off the machine. It stays off until
NEBIUS_API_KEY is set, and then runs only when the person presses the button.
"""

from __future__ import annotations

import base64
import json
import math
import os
import textwrap
import urllib.error
import urllib.request
from urllib.parse import urlsplit

API_URL = "https://api.tokenfactory.nebius.com/v1/chat/completions"
DEFAULT_MODEL = "nvidia/Nemotron-3.5-Super-VL"
MAX_WORDS = 400
TIMEOUT_S = 60

# The same ranges as the sliders in DeviceSwapEditor.tsx.
RANGES: dict[str, tuple[float, float, str]] = {
    "brightness": (0.4, 1.6, "light on the new phone; 1 keeps the light measured from the video"),
    "reflections": (0.0, 1.0, "how much of the old phone's real reflections stay on the new glass"),
    "roundness": (0.0, 0.4, "corner radius as a share of the phone's width"),
    "cover": (0.0, 0.08, "how far the new phone grows to hide edges of the old one"),
}

SCHEMA = {
    "type": "object",
    "properties": {
        **{key: {"type": "number", "minimum": low, "maximum": high} for key, (low, high, _) in RANGES.items()},
        "reason": {"type": "string", "description": "One plain sentence, under 25 words, on what changed and why."},
    },
    "required": [*RANGES, "reason"],
    "additionalProperties": False,
}

PROMPT = (
    "You match a phone that was composited into a video frame to the room around it. The picture is the "
    "current result. Compare the phone's light, reflections, corners and edges with the hand and the "
    "background, then return better settings that also follow the person's request. Change only what the "
    "picture or the request calls for. Judge the phone and the light, never the person. "
    "If the request needs something these settings cannot do, such as a colour change, say so in the reason."
    "\nSettings:\n"
    + "\n".join(f"- {key} ({low} to {high}): {about}" for key, (low, high, about) in RANGES.items())
    + "\nAnswer with JSON only, using these keys plus reason."
)


class LookError(Exception):
    """A failure whose text is safe to show to the person."""


def look_ready() -> bool:
    return bool(os.environ.get("NEBIUS_API_KEY", "").strip())


def own_page(origin: str | None) -> bool:
    """Only Conjure's own page may spend the key. Other sites can reach a local port too."""
    if origin is None:
        return True  # not a browser
    parts = urlsplit(origin)
    return parts.hostname in {"localhost", "127.0.0.1", "::1", "tauri.localhost"}


def clean_look(values: object) -> dict[str, float]:
    """Every setting as a number inside its slider's range. Raises when one is missing."""
    if not isinstance(values, dict):
        raise LookError("The model's answer was not usable. Try again.")
    out = {}
    for key, (low, high, _) in RANGES.items():
        value = values.get(key)
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
            raise LookError("The model's answer was not usable. Try again.")
        out[key] = min(high, max(low, float(value)))
    return out


def read_answer(reply: object) -> dict[str, object]:
    try:
        text = reply["choices"][0]["message"]["content"]  # type: ignore[index]
        # Some models wrap JSON in a code fence or think out loud first.
        values = json.loads(text[text.index("{") : text.rindex("}") + 1])
    except (KeyError, IndexError, TypeError, ValueError, AttributeError) as exc:
        raise LookError("The model's answer was not usable. Try again.") from exc
    return {"look": clean_look(values), "reason": textwrap.shorten(str(values.get("reason", "")), 300, placeholder="…")}


def build_request(jpeg: bytes, wish: str, look: dict[str, float]) -> dict[str, object]:
    ask = f"Current settings: {json.dumps(look)}\nRequest: {wish.strip()[:MAX_WORDS] or 'Make it look real.'}"
    picture = "data:image/jpeg;base64," + base64.b64encode(jpeg).decode()
    return {
        "model": os.environ.get("NEBIUS_MODEL", "").strip() or DEFAULT_MODEL,
        "temperature": 0.2,
        "max_tokens": 4000,
        "messages": [
            {"role": "system", "content": PROMPT},
            {
                "role": "user",
                "content": [{"type": "text", "text": ask}, {"type": "image_url", "image_url": {"url": picture}}],
            },
        ],
        "response_format": {
            "type": "json_schema",
            "json_schema": {"name": "phone_look", "schema": SCHEMA, "strict": True},
        },
    }


def suggest_look(jpeg: bytes, wish: str, look: dict[str, float]) -> dict[str, object]:
    key = os.environ.get("NEBIUS_API_KEY", "").strip()
    if not key:
        raise LookError("Set NEBIUS_API_KEY to use the look assistant.")
    request = urllib.request.Request(
        API_URL,
        data=json.dumps(build_request(jpeg, wish, look)).encode(),
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_S) as response:
            reply = json.load(response)
    except urllib.error.HTTPError as exc:
        why = {
            401: "Nebius did not accept the API key.",
            402: "The Nebius account is out of credit.",
            404: "Nebius does not offer this model. Set NEBIUS_MODEL to one that reads images.",
            429: "Nebius is limiting requests. Wait a minute and try again.",
            529: "Nebius is busy. Try again in a moment.",
        }.get(exc.code, f"Nebius answered {exc.code}.")
        raise LookError(why) from exc
    except (OSError, ValueError) as exc:
        raise LookError("Could not reach Nebius. Check the internet connection.") from exc
    return read_answer(reply)
