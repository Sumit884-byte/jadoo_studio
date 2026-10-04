from __future__ import annotations

import io
import os
from functools import lru_cache

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from PIL import Image

from matte import MODEL_PATH, infer_matte, load_session

app = FastAPI(title="Jadoo vision", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


@lru_cache(maxsize=1)
def session():
    return load_session()


@app.get("/health")
def health() -> dict[str, object]:
    return {
        "ok": MODEL_PATH.exists(),
        "model": "rmbg-1.4",
        "device": "cpu",
        "ready": MODEL_PATH.exists(),
    }


@app.post("/v1/matte")
async def matte(request: Request) -> Response:
    body = await request.body()
    if len(body) < 32 or len(body) > 6_000_000:
        raise HTTPException(400, "Send a JPEG or PNG frame under 6MB")
    try:
        image = Image.open(io.BytesIO(body)).convert("RGB")
    except Exception as exc:
        raise HTTPException(400, "Could not decode image") from exc
    if max(image.size) > 1600:
        image.thumbnail((960, 960))
    try:
        mask = infer_matte(session(), image)
    except FileNotFoundError as exc:
        raise HTTPException(503, str(exc)) from exc
    out = io.BytesIO()
    mask.save(out, format="PNG", optimize=True)
    return Response(out.getvalue(), media_type="image/png")
