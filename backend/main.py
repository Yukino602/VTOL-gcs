"""Ground station backend.

    uvicorn main:app --reload

- GET  /api/health   quick check that the server is up and the link status
- GET  /api/state    one snapshot of the latest telemetry (handy for debugging)
- WS   /ws           pushes a snapshot 10x per second; accepts commands:
                     {"type": "command", "name": "arm" | "disarm" | "force_disarm" | "land" | "rtl"}
"""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from urllib.parse import urlsplit

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

import config
from telemetry import MavlinkLink

link = MavlinkLink()
ALLOWED_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]


@asynccontextmanager
async def lifespan(_: FastAPI):
    link.start()
    yield
    link.stop()


app = FastAPI(title="VTOL Ground Station", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health() -> dict:
    snap = link.snapshot()
    return {"ok": True, "link": snap["link"]}


@app.get("/api/state")
def state() -> dict:
    return link.snapshot()


def from_our_page(ws: WebSocket) -> bool:
    """Browsers let any website open a WebSocket to this computer, and this one can arm the aircraft."""
    origin = ws.headers.get("origin")
    if origin is None:  # a script, not a browser
        return True
    return origin in ALLOWED_ORIGINS or urlsplit(origin).netloc == ws.headers.get("host")


@app.websocket("/ws")
async def telemetry_socket(ws: WebSocket) -> None:
    if not from_our_page(ws):
        await ws.close(code=1008)
        return
    await ws.accept()

    async def push() -> None:
        period = 1.0 / config.PUSH_RATE_HZ
        while True:
            await ws.send_json({"type": "state", **link.snapshot()})
            await asyncio.sleep(period)

    async def receive() -> None:
        while True:
            try:
                data = await ws.receive_json()
            except (ValueError, KeyError):  # not JSON, or not text
                continue
            if isinstance(data, dict) and data.get("type") == "command":
                link.send_command(str(data.get("name", "")))  # progress shows up as "command" in the snapshot

    tasks = [asyncio.create_task(push()), asyncio.create_task(receive())]
    try:
        done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for task in done:  # a closed browser tab ends up here as WebSocketDisconnect
            exc = task.exception()
            if exc and not isinstance(exc, WebSocketDisconnect):
                raise exc
    finally:
        for task in tasks:
            task.cancel()
