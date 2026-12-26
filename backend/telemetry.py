"""MAVLink link: reads messages from the drone, keeps the latest values, sends commands.

A background thread does the blocking radio reads. The web server only ever calls
`snapshot()` (latest values as a plain dict) and `send_command()`.
"""

from __future__ import annotations

import math
import os
import threading
import time
from collections import deque
from datetime import datetime

os.environ.setdefault("MAVLINK20", "1")  # must be set before importing mavutil
from pymavlink import mavutil  # noqa: E402

import config  # noqa: E402

mav_enums = mavutil.mavlink

# Keep in sync with docs/message-contract.md
MODE_NAMES = {
    0: "Hover",
    1: "Transition to forward",
    2: "Forward flight",
    3: "Transition to hover",
    4: "Land",
    5: "Return home",
}
FORCE_DISARM_MAGIC = 21196

# Messages to ask the flight controller for, and how often (Hz). ArduPilot only streams
# on a telemetry UART when a GCS asks (or SRn_* params are set), so we ask ourselves.
STREAM_RATES_HZ = {
    "ATTITUDE": 10,
    "VFR_HUD": 5,
    "GLOBAL_POSITION_INT": 5,
    "SERVO_OUTPUT_RAW": 5,
    "SYS_STATUS": 2,
}
STREAM_REQUEST_EVERY_S = 5.0  # re-ask until data flows (radio may link up after we start)

COMMANDS = {
    "arm": (mav_enums.MAV_CMD_COMPONENT_ARM_DISARM, [1, 0]),
    "disarm": (mav_enums.MAV_CMD_COMPONENT_ARM_DISARM, [0, 0]),
    "force_disarm": (mav_enums.MAV_CMD_COMPONENT_ARM_DISARM, [0, FORCE_DISARM_MAGIC]),
    "land": (mav_enums.MAV_CMD_NAV_LAND, []),
    "rtl": (mav_enums.MAV_CMD_NAV_RETURN_TO_LAUNCH, []),
}

SEVERITY_LEVEL = {  # MAV_SEVERITY -> what the UI colours by
    0: "warning", 1: "warning", 2: "warning", 3: "warning",
    4: "caution", 5: "info", 6: "info", 7: "info",
}


def pwm_to_tilt_deg(pwm: int) -> float | None:
    if not pwm:
        return None
    return max(0.0, min(90.0, (pwm - 1000) / 1000 * 90))


class MavlinkLink:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._send_lock = threading.Lock()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._conn = None
        self.recording_path: str | None = None

        self._state: dict = {
            "armed": False,
            "mode": None,
            "attitude": {"roll": None, "pitch": None, "yaw": None},
            "hud": {"airspeed": None, "groundspeed": None, "alt": None,
                    "climb": None, "heading": None, "throttle": None},
            "position": {"lat": None, "lon": None, "relative_alt": None},
            "battery": {"voltage": None, "current": None, "remaining": None},
            "servos": {"motors": [None, None, None], "tilt_deg": None, "elevons": [None, None]},
            "radio": {"rssi": None, "remrssi": None, "noise": None, "rxerrors": None},
            "payload": {},
        }
        self._last_seen: dict[str, float] = {}
        self._messages: deque[dict] = deque(maxlen=50)
        # arm/disarm/force_disarm share one MAVLink command id, so remember which name was sent
        self._last_sent_name: dict[int, str] = {}

    # --- lifecycle ------------------------------------------------------
    def start(self) -> None:
        self._thread = threading.Thread(target=self._run, name="mavlink-reader", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=2)
        if self._conn:
            self._conn.close()

    # --- public API -------------------------------------------------------
    def snapshot(self) -> dict:
        now = time.monotonic()
        with self._lock:
            ages = {name: round(now - seen, 2) for name, seen in self._last_seen.items()}
            hb_age = ages.get("HEARTBEAT")
            return {
                "time": time.time(),
                "link": {
                    "connection": config.CONNECTION,
                    "connected": hb_age is not None and hb_age < config.LINK_LOST_AFTER_S,
                    "heartbeat_age": hb_age,
                    "stale_after": config.STALE_AFTER_S,
                    "recording": self.recording_path,
                },
                "ages": ages,
                **{key: (dict(value) if isinstance(value, dict) else value)
                   for key, value in self._state.items()},
                "messages": list(self._messages),
            }

    def send_command(self, name: str) -> bool:
        if name not in COMMANDS:
            self._add_message("warning", f"Unknown command: {name}")
            return False
        if self._conn is None:
            self._add_message("warning", "No link: command not sent")
            return False
        command, params = COMMANDS[name]
        params = (params + [0] * 7)[:7]
        self._last_sent_name[command] = name
        with self._send_lock:
            self._conn.mav.command_long_send(
                config.TARGET_SYSTEM, config.TARGET_COMPONENT, command, 0, *params)
        self._add_message("info", f"Sent: {name}")
        return True

    # --- background thread ---------------------------------------------
    def _run(self) -> None:
        while not self._stop.is_set():
            try:
                self._connect()
                self._read_loop()
            except Exception as exc:  # serial unplugged, port busy, ...
                self._add_message("warning", f"Link error: {exc}. Retrying in 2 s")
                self._conn = None
                self._stop.wait(2)

    def _connect(self) -> None:
        self._conn = mavutil.mavlink_connection(
            config.CONNECTION, baud=config.BAUD, autoreconnect=True,
            source_system=config.GCS_SYSTEM_ID, source_component=config.GCS_COMPONENT_ID)
        config.RECORD_DIR.mkdir(parents=True, exist_ok=True)
        path = config.RECORD_DIR / f"flight_{datetime.now():%Y%m%d_%H%M%S}.tlog"
        self._conn.setup_logfile(str(path))
        self.recording_path = path.name
        self._add_message("info", f"Listening on {config.CONNECTION}")

    def _read_loop(self) -> None:
        last_gcs_heartbeat = 0.0
        last_stream_request = 0.0
        while not self._stop.is_set():
            now = time.monotonic()
            if now - last_stream_request >= STREAM_REQUEST_EVERY_S and self._needs_streams(now):
                last_stream_request = now
                self._request_streams()
            if now - last_gcs_heartbeat >= 1.0:  # lets the drone know the GCS is alive
                last_gcs_heartbeat = now
                with self._send_lock:
                    self._conn.mav.heartbeat_send(
                        mav_enums.MAV_TYPE_GCS, mav_enums.MAV_AUTOPILOT_INVALID, 0, 0, 0)

            msg = self._conn.recv_match(blocking=True, timeout=0.2)
            if msg is None or msg.get_type() == "BAD_DATA":
                continue
            if msg.get_srcSystem() == config.GCS_SYSTEM_ID:
                continue  # our own echo
            self._handle(msg)

    def _needs_streams(self, now: float) -> bool:
        """True when the drone is alive but the main data isn't arriving yet."""
        with self._lock:
            hb = self._last_seen.get("HEARTBEAT")
            att = self._last_seen.get("ATTITUDE")
        alive = hb is not None and now - hb < config.LINK_LOST_AFTER_S
        return alive and (att is None or now - att > config.STALE_AFTER_S)

    def _request_streams(self) -> None:
        with self._send_lock:
            for name, hz in STREAM_RATES_HZ.items():
                msg_id = getattr(mav_enums, f"MAVLINK_MSG_ID_{name}")
                self._conn.mav.command_long_send(
                    config.TARGET_SYSTEM, config.TARGET_COMPONENT,
                    mav_enums.MAV_CMD_SET_MESSAGE_INTERVAL, 0,
                    msg_id, int(1e6 / hz), 0, 0, 0, 0, 0)
        self._add_message("info", "Requested telemetry streams from the flight controller")

    # --- message decoding ------------------------------------------------
    def _handle(self, msg) -> None:
        kind = msg.get_type()
        s = self._state
        with self._lock:
            self._last_seen[kind] = time.monotonic()

            if kind == "HEARTBEAT":
                if msg.type == mav_enums.MAV_TYPE_GCS:
                    return
                s["armed"] = bool(msg.base_mode & mav_enums.MAV_MODE_FLAG_SAFETY_ARMED)
                if msg.autopilot == mav_enums.MAV_AUTOPILOT_ARDUPILOTMEGA:
                    s["mode"] = mavutil.mode_string_v10(msg)  # e.g. STABILIZE, QHOVER
                else:  # our own firmware
                    s["mode"] = MODE_NAMES.get(msg.custom_mode, f"Unknown ({msg.custom_mode})")

            elif kind == "ATTITUDE":
                s["attitude"] = {
                    "roll": round(math.degrees(msg.roll), 1),
                    "pitch": round(math.degrees(msg.pitch), 1),
                    "yaw": round(math.degrees(msg.yaw) % 360, 1),
                }

            elif kind == "VFR_HUD":
                s["hud"] = {
                    "airspeed": round(msg.airspeed, 1),
                    "groundspeed": round(msg.groundspeed, 1),
                    "alt": round(msg.alt, 1),
                    "climb": round(msg.climb, 1),
                    "heading": msg.heading,
                    "throttle": msg.throttle,
                }

            elif kind == "GLOBAL_POSITION_INT":
                s["position"] = {
                    "lat": msg.lat / 1e7,
                    "lon": msg.lon / 1e7,
                    "relative_alt": round(msg.relative_alt / 1000, 1),
                }

            elif kind == "SYS_STATUS":
                s["battery"] = {
                    "voltage": round(msg.voltage_battery / 1000, 2) if msg.voltage_battery != 65535 else None,
                    "current": round(msg.current_battery / 100, 1) if msg.current_battery >= 0 else None,
                    "remaining": msg.battery_remaining if msg.battery_remaining >= 0 else None,
                }

            elif kind == "SERVO_OUTPUT_RAW":
                s["servos"] = {
                    "motors": [msg.servo1_raw, msg.servo2_raw, msg.servo3_raw],
                    "tilt_deg": pwm_to_tilt_deg(msg.servo4_raw),
                    "elevons": [msg.servo6_raw, msg.servo7_raw],
                }

            elif kind == "RADIO_STATUS":
                s["radio"] = {"rssi": msg.rssi, "remrssi": msg.remrssi,
                              "noise": msg.noise, "rxerrors": msg.rxerrors}

            elif kind == "NAMED_VALUE_FLOAT":
                name = msg.name.rstrip("\x00") if isinstance(msg.name, str) else msg.name.decode().rstrip("\x00")
                s["payload"][name] = round(msg.value, 2)
                self._last_seen[f"payload.{name}"] = time.monotonic()

        # These add to the message feed (outside the state lock to keep it simple)
        if kind == "STATUSTEXT":
            text = msg.text.rstrip("\x00") if isinstance(msg.text, str) else msg.text.decode().rstrip("\x00")
            self._add_message(SEVERITY_LEVEL.get(msg.severity, "info"), text)
        elif kind == "COMMAND_ACK":
            label = self._last_sent_name.get(msg.command, str(msg.command))
            accepted = msg.result == mav_enums.MAV_RESULT_ACCEPTED
            result = mav_enums.enums["MAV_RESULT"][msg.result].name.replace("MAV_RESULT_", "").lower()
            self._add_message("info" if accepted else "caution", f"{label}: {result}")

    def _add_message(self, level: str, text: str) -> None:
        with self._lock:
            self._messages.appendleft({"time": time.time(), "level": level, "text": text})
