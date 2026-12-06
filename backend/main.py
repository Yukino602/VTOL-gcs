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

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

import config
from telemetry import MavlinkLink

link = MavlinkLink()


@asynccontextmanager
async def lifespan(_: FastAPI):
    link.start()
    yield
    link.stop()


app = FastAPI(title="VTOL Ground Station", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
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


@app.websocket("/ws")
async def telemetry_socket(ws: WebSocket) -> None:
    await ws.accept()

    async def push() -> None:
        period = 1.0 / config.PUSH_RATE_HZ
        while True:
            await ws.send_json({"type": "state", **link.snapshot()})
            await asyncio.sleep(period)

    async def receive() -> None:
        while True:
            data = await ws.receive_json()
            if data.get("type") == "command":
                ok = link.send_command(str(data.get("name", "")))
                await ws.send_json({"type": "command_sent", "name": data.get("name"), "ok": ok})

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
