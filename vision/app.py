from __future__ import annotations

import base64
import binascii
import io
import mimetypes
import os
from functools import lru_cache
from pathlib import Path

import numpy as np
from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from fastapi.staticfiles import StaticFiles
from PIL import Image
from pydantic import BaseModel, Field

from depth import DEPTH_MODEL_PATH, depth_to_png16, infer_depth, load_depth_session
from device import device_ready, find_device, load_device_model
from look import LookError, clean_look, look_ready, own_page, suggest_look
from matte import infer_matte

app = FastAPI(title="Conjure vision", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
    expose_headers=["X-Depth-Width", "X-Depth-Height"],
)


@lru_cache(maxsize=1)
def depth_session():
    return load_depth_session()


@lru_cache(maxsize=1)
def device_model():
    return load_device_model()


@app.get("/health")
def health() -> dict[str, object]:
    return {
        "ok": device_ready(),
        "model": "dfine-s+sam2.1-tiny",
        "device": "cpu",
        "ready": device_ready(),
        "depth": DEPTH_MODEL_PATH.exists(),
        "device_finder": device_ready(),
        "look_assistant": look_ready(),
    }


async def read_frame(request: Request) -> Image.Image:
    return decode_frame(await request.body())


def decode_frame(body: bytes) -> Image.Image:
    if len(body) < 32 or len(body) > 6_000_000:
        raise HTTPException(400, "Send a JPEG or PNG frame under 6MB")
    try:
        image = Image.open(io.BytesIO(body)).convert("RGB")
    except Exception as exc:
        raise HTTPException(400, "Could not decode image") from exc
    if max(image.size) > 1600:
        image.thumbnail((960, 960))
    return image


@app.post("/v1/matte")
async def matte(request: Request) -> Response:
    """Greyscale cutout of the hand and person, or 204 when nobody is found."""
    image = await read_frame(request)
    try:
        mask = infer_matte(device_model(), image)
    except FileNotFoundError as exc:
        raise HTTPException(503, str(exc)) from exc
    if mask is None:
        return Response(status_code=204)
    out = io.BytesIO()
    mask.save(out, format="PNG", optimize=True)
    return Response(out.getvalue(), media_type="image/png")


@app.post("/v1/depth")
async def depth(request: Request, raw: bool = False) -> Response:
    """16-bit relative depth, brighter = nearer, stretched per frame.

    raw=1 sends little-endian uint16 rows: a browser canvas would cut a PNG to 8 bits.
    """
    image = await read_frame(request)
    try:
        values = infer_depth(depth_session(), image)
    except FileNotFoundError as exc:
        raise HTTPException(503, str(exc)) from exc
    if raw:
        height, width = values.shape
        return Response(
            np.asarray(depth_to_png16(values)).astype("<u2").tobytes(),
            media_type="application/octet-stream",
            headers={"X-Depth-Width": str(width), "X-Depth-Height": str(height)},
        )
    out = io.BytesIO()
    depth_to_png16(values).save(out, format="PNG")
    return Response(out.getvalue(), media_type="image/png")


@app.post("/v1/device")
async def device(request: Request) -> dict[str, object]:
    """Corners of the held phone as fractions of the frame, or found=false when unsure."""
    image = await read_frame(request)
    try:
        hit = find_device(device_model(), image)
    except FileNotFoundError as exc:
        raise HTTPException(503, str(exc)) from exc
    if hit is None:
        return {"found": False}
    return {"found": True, "score": hit.score, "quad": hit.quad}


class LookRequest(BaseModel):
    image: str = Field(max_length=8_000_000)
    wish: str = Field(default="", max_length=400)
    look: dict[str, float]


@app.post("/v1/look")
async def look(body: LookRequest, request: Request) -> dict[str, object]:
    """Swap settings suggested by a vision model on Nebius. Sends this one picture off the machine."""
    if not own_page(request.headers.get("origin")):
        raise HTTPException(403, "Only the Conjure studio can use the look assistant")
    if not look_ready():
        raise HTTPException(503, "Set NEBIUS_API_KEY to use the look assistant.")
    try:
        image = decode_frame(base64.b64decode(body.image, validate=True))
    except binascii.Error as exc:
        raise HTTPException(400, "Could not decode image") from exc
    # Written again from pixels, so nothing hidden in the file (place, device) goes along.
    image.thumbnail((1024, 1024))
    out = io.BytesIO()
    image.save(out, format="JPEG", quality=88)
    try:
        return await run_in_threadpool(suggest_look, out.getvalue(), body.wish, clean_look(body.look))
    except LookError as exc:
        raise HTTPException(502, str(exc)) from exc


STUDIO = Path(__file__).resolve().parent.parent / "desktop" / "dist"
if STUDIO.is_dir():
    # Windows takes file types from its registry, which often calls scripts plain text; browsers refuse those.
    mimetypes.add_type("text/javascript", ".js")
    mimetypes.add_type("text/javascript", ".mjs")
    mimetypes.add_type("application/wasm", ".wasm")
    app.mount("/", StaticFiles(directory=STUDIO, html=True), name="studio")
