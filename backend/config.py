"""Backend settings. Override any of them with environment variables.

Examples (PowerShell):
    $env:GCS_CONNECTION = "COM5"; uvicorn main:app
Examples (bash):
    GCS_CONNECTION=/dev/ttyUSB0 uvicorn main:app
"""

import os
from pathlib import Path

# Where MAVLink comes from:
#   tcp:127.0.0.1:5760   -> the mock drone, or ArduPilot SITL (default)
#   COM5 / /dev/ttyUSB0  -> the real SiK ground radio
#   udpin:0.0.0.0:14550  -> anything that sends MAVLink over UDP
CONNECTION = os.environ.get("GCS_CONNECTION", "tcp:127.0.0.1:5760")

# Serial speed for the SiK radio (ignored for UDP)
BAUD = int(os.environ.get("GCS_BAUD", "57600"))

# How often the browser gets a fresh snapshot
PUSH_RATE_HZ = float(os.environ.get("GCS_PUSH_RATE_HZ", "10"))

# A value is "stale" when its message has not arrived for this many seconds
STALE_AFTER_S = float(os.environ.get("GCS_STALE_AFTER_S", "2"))

# Link is "lost" when no HEARTBEAT has arrived for this many seconds
LINK_LOST_AFTER_S = float(os.environ.get("GCS_LINK_LOST_AFTER_S", "3"))

# Every received message is recorded here as a .tlog (replayable, opens in QGroundControl)
RECORD_DIR = Path(os.environ.get("GCS_RECORD_DIR", Path(__file__).parent / "recordings"))

# Our identity on the MAVLink network (see docs/message-contract.md)
GCS_SYSTEM_ID = 255
GCS_COMPONENT_ID = 190
TARGET_SYSTEM = 1
TARGET_COMPONENT = 1
