"""End-to-end smoke test: mock drone -> backend -> WebSocket.

Start these first (CI does it for you):
    python mock_drone/mock_drone.py --no-auto-arm
    cd backend && uvicorn main:app --port 8000

Then:
    python tests/smoke_test.py            # or --url ws://host:port/ws

Checks that telemetry flows through, every contract message is arriving,
and an arm command round-trips to the drone and back.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import time

import websockets

# Messages the dashboard needs (docs/message-contract.md)
REQUIRED = ["HEARTBEAT", "ATTITUDE", "VFR_HUD", "GLOBAL_POSITION_INT", "SYS_STATUS", "SERVO_OUTPUT_RAW"]


async def next_state(ws) -> dict:
    while True:
        msg = json.loads(await ws.recv())
        if msg.get("type") == "state":
            return msg


async def wait_for(ws, what: str, check, timeout: float) -> dict:
    deadline = time.monotonic() + timeout
    last: dict = {}
    while time.monotonic() < deadline:
        try:
            last = await asyncio.wait_for(next_state(ws), timeout=max(0.1, deadline - time.monotonic()))
        except TimeoutError:
            break
        if check(last):
            print(f"ok   {what}")
            return last
    raise AssertionError(f"timed out waiting for: {what}\nlast state: {json.dumps(last, indent=2)[:3000]}")


async def run(url: str) -> None:
    async with websockets.connect(url) as ws:
        await wait_for(ws, "link connected", lambda s: s["link"]["connected"], 15)
        await wait_for(ws, "all contract messages fresh",
                       lambda s: all(s["ages"].get(m, 99) < s["link"]["stale_after"] for m in REQUIRED), 10)
        s = await wait_for(ws, "on the ground in Hover, disarmed",
                           lambda s: s["mode"] == "Hover" and s["armed"] is False, 5)

        assert s["battery"]["voltage"] and s["battery"]["remaining"] is not None, s["battery"]
        assert s["position"]["lat"] is not None and s["position"]["lon"] is not None, s["position"]
        assert len(s["servos"]["motors"]) == 3, s["servos"]
        print("ok   battery, position and servo values present")

        await ws.send(json.dumps({"type": "command", "name": "arm"}))
        await wait_for(ws, "drone reports armed", lambda s: s["armed"] is True, 5)
        await wait_for(ws, "arm acknowledged in the message feed",
                       lambda s: any(m["text"] == "arm: accepted" for m in s["messages"]), 5)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="ws://127.0.0.1:8000/ws")
    args = parser.parse_args()
    try:
        asyncio.run(run(args.url))
    except AssertionError as exc:
        print(f"FAIL {exc}")
        return 1
    print("Smoke test passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
