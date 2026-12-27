"""MAVLink link: reads messages from the drone, keeps the latest values, sends commands.

A background thread does the blocking radio reads. The web server only ever calls
`snapshot()` (latest values as a plain dict) and `send_command()`.
"""

from __future__ import annotations

import contextlib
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

COMMAND_TRIES = 3  # a radio drops packets, so repeat a command until the aircraft replies
COMMAND_REPLY_WAIT_S = 1.0  # per try
COMMAND_MAX_AGE_S = 4.0  # never send an old command, for example when a broken link comes back
LATE_REPLY_S = 15.0
MISSED_ARMING_AFTER_S = 5.0  # after a longer gap we can't tell when or where the aircraft armed

COMMANDS = {
    "arm": (mav_enums.MAV_CMD_COMPONENT_ARM_DISARM, [1, 0]),
    "disarm": (mav_enums.MAV_CMD_COMPONENT_ARM_DISARM, [0, 0]),
    "force_disarm": (mav_enums.MAV_CMD_COMPONENT_ARM_DISARM, [0, FORCE_DISARM_MAGIC]),
    "land": (mav_enums.MAV_CMD_NAV_LAND, []),
    "rtl": (mav_enums.MAV_CMD_NAV_RETURN_TO_LAUNCH, []),
}
COMMAND_LABELS = {
    "arm": "Arm", "disarm": "Disarm", "force_disarm": "Force disarm", "land": "Land here", "rtl": "Return home",
}

SEVERITY_LEVEL = {  # MAV_SEVERITY -> what the UI colours by
    0: "warning", 1: "warning", 2: "warning", 3: "warning",
    4: "caution", 5: "info", 6: "info", 7: "info",
}


def pwm_to_tilt_deg(pwm: int) -> float | None:
    if not pwm:
        return None
    return max(0.0, min(90.0, (pwm - 1000) / 1000 * 90))


def num(value: float, digits: int) -> float | None:
    """Rounded, or None for NaN and infinity (a failed sensor). JSON can't carry those."""
    return round(value, digits) if math.isfinite(value) else None


def text_of(raw: str | bytes) -> str:
    return (raw if isinstance(raw, str) else raw.decode(errors="replace")).rstrip("\x00")


class FlightLog:
    """The .tlog file. If the disk fails, recording stops but telemetry carries on."""

    def __init__(self, path, on_error) -> None:
        self._file = open(path, "wb")  # noqa: SIM115 - open for the whole flight
        self._on_error = on_error

    def write(self, data: bytes) -> None:
        if self._file is None:
            return
        try:
            self._file.write(data)
        except OSError as exc:
            self.close()
            self._on_error(exc)

    def close(self) -> None:
        file, self._file = self._file, None
        if file is not None:
            with contextlib.suppress(OSError):
                file.close()


def _raise_closed() -> None:
    raise ConnectionError("the other side closed the connection")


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
            "armed_at": None,  # unix time, None when we did not see it happen
            "home": None,  # {"lat", "lon", "from_takeoff"}
            "mode": None,
            "attitude": {"roll": None, "pitch": None, "yaw": None},
            "hud": {"airspeed": None, "groundspeed": None,
                    "climb": None, "heading": None, "throttle": None},
            "position": {"lat": None, "lon": None, "relative_alt": None},
            "battery": {"voltage": None, "current": None, "remaining": None},
            "servos": {"motors": [None, None, None], "tilt_deg": [None, None], "elevons": [None, None]},
            "radio": {"rssi": None, "remrssi": None, "noise": None, "rxerrors": None},
            "payload": {},
            "command": None,  # last command: {"name", "status", "time"}
        }
        self._last_seen: dict[str, float] = {}
        self._messages: deque[dict] = deque(maxlen=50)
        # arm/disarm/force_disarm share one MAVLink command id, so remember which name was sent
        self._last_sent_name: dict[int, str] = {}
        self._pending: dict | None = None  # command still waiting for its COMMAND_ACK
        self._streams_logged = False
        self._heard_at: float | None = None  # last message of any kind from our aircraft
        self._strangers: set[tuple[int, int]] = set()

    # --- lifecycle ------------------------------------------------------
    def start(self) -> None:
        self._thread = threading.Thread(target=self._run, name="mavlink-reader", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=2)
        if self._conn:
            if self._conn.logfile:
                self._conn.logfile.close()
            self._conn.close()

    # --- public API -------------------------------------------------------
    def snapshot(self) -> dict:
        now = time.monotonic()
        with self._lock:
            ages = {name: round(now - seen, 2) for name, seen in self._last_seen.items()}
            silent_for = (round(now - self._heard_at, 2)
                          if self._heard_at is not None and "HEARTBEAT" in ages else None)
            return {
                "time": time.time(),
                "link": {
                    "connection": config.CONNECTION,
                    "connected": silent_for is not None and silent_for < config.LINK_LOST_AFTER_S,
                    "silent_for": silent_for,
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
        label = COMMAND_LABELS[name]
        if self._conn is None:
            self._set_command(name, "failed")
            self._add_message("warning", f"{label}: not sent, no link")
            return False
        command, params = COMMANDS[name]
        with self._lock:
            self._last_sent_name[command] = name
            # A newer command replaces an older one, so an old "arm" is never repeated after "disarm".
            # The reader thread sends it, so a slow radio never blocks the web server.
            self._pending = {"name": name, "command": command, "params": (params + [0] * 7)[:7],
                             "tries": 0, "next_try": 0.0, "give_up_at": time.monotonic() + COMMAND_MAX_AGE_S}
        self._set_command(name, "sending")
        self._add_message("info", f"Sent: {label}")
        return True

    def _set_command(self, name: str, status: str) -> None:
        with self._lock:
            self._state["command"] = {"name": name, "status": status, "time": time.time()}

    def _work_on_command(self, now: float) -> None:
        """Send the waiting command, repeat it if there is no reply, then give up and say so."""
        with self._lock:
            p = self._pending
            if p is None or (now < p["next_try"] and now < p["give_up_at"]):
                return
            gave_up = p["tries"] >= COMMAND_TRIES or now >= p["give_up_at"]
            if gave_up:
                self._pending = None
            else:
                p["tries"] += 1
                p["next_try"] = now + COMMAND_REPLY_WAIT_S
        if gave_up:
            self._set_command(p["name"], "no_reply" if p["tries"] else "failed")
            reason = "no reply from the aircraft" if p["tries"] else "not sent, the link was down"
            self._add_message("warning", f"{COMMAND_LABELS[p['name']]}: {reason}")
            return
        with self._send_lock:
            self._conn.mav.command_long_send(
                config.TARGET_SYSTEM, config.TARGET_COMPONENT, p["command"], p["tries"] - 1, *p["params"])

    # --- background thread ---------------------------------------------
    def _run(self) -> None:
        while not self._stop.is_set():
            try:
                self._connect()
                self._read_loop()
            except Exception as exc:  # serial unplugged, port busy, ...
                self._add_message("warning", f"Link error: {exc}. Retrying in 2 s")
                conn, self._conn = self._conn, None
                self.recording_path = None
                if conn is not None:
                    if conn.logfile:
                        conn.logfile.close()
                    with contextlib.suppress(Exception):
                        conn.close()  # or Windows keeps the COM port locked and we can't reopen it
                self._drop_pending()
                self._stop.wait(2)

    def _drop_pending(self) -> None:
        with self._lock:
            p, self._pending = self._pending, None
        if p:
            self._set_command(p["name"], "failed")
            self._add_message("warning", f"{COMMAND_LABELS[p['name']]}: link broke before a reply")

    def _connect(self) -> None:
        # We reconnect ourselves in _run. pymavlink would do it silently and block this thread meanwhile.
        conn = mavutil.mavlink_connection(
            config.CONNECTION, baud=config.BAUD, autoreconnect=False,
            source_system=config.GCS_SYSTEM_ID, source_component=config.GCS_COMPONENT_ID)
        if isinstance(conn, mavutil.mavtcp):
            conn.handle_eof = _raise_closed  # otherwise a closed connection just looks quiet
        try:
            config.RECORD_DIR.mkdir(parents=True, exist_ok=True)
            path = config.RECORD_DIR / f"flight_{datetime.now():%Y%m%d_%H%M%S}.tlog"
            conn.logfile = FlightLog(path, self._recording_failed)
            self.recording_path = path.name
        except OSError as exc:
            self._recording_failed(exc)
        self._conn = conn
        self._add_message("info", f"Listening on {config.CONNECTION}")

    def _recording_failed(self, exc: OSError) -> None:
        self.recording_path = None
        self._add_message("warning", f"Not recording: {exc}")

    def _read_loop(self) -> None:
        last_gcs_heartbeat = 0.0
        last_stream_request = 0.0
        while not self._stop.is_set():
            now = time.monotonic()
            self._work_on_command(now)
            if now - last_stream_request >= STREAM_REQUEST_EVERY_S and self._needs_streams(now):
                last_stream_request = now
                self._request_streams()
            if now - last_gcs_heartbeat >= 1.0:  # lets the drone know the GCS is alive
                last_gcs_heartbeat = now
                with self._send_lock:
                    self._conn.mav.heartbeat_send(
                        mav_enums.MAV_TYPE_GCS, mav_enums.MAV_AUTOPILOT_INVALID, 0, 0, 0)

            msg = self._conn.recv_match(blocking=True, timeout=0.05)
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
        if not self._streams_logged:  # asked again every few seconds, but say it once
            self._streams_logged = True
            self._add_message("info", "Requested telemetry streams from the flight controller")

    # --- message decoding ------------------------------------------------
    def _handle(self, msg) -> None:
        kind = msg.get_type()
        s = self._state
        sender = (msg.get_srcSystem(), msg.get_srcComponent())
        ours = sender == (config.TARGET_SYSTEM, config.TARGET_COMPONENT)
        if not ours and kind != "RADIO_STATUS":  # that one comes from the SiK radio itself
            self._ignore(sender)
            return
        now = time.monotonic()
        with self._lock:
            last_heartbeat = self._last_seen.get("HEARTBEAT", -math.inf)
            self._last_seen[kind] = now
            if ours:
                self._heard_at = now

            if kind == "HEARTBEAT":
                self._set_armed(bool(msg.base_mode & mav_enums.MAV_MODE_FLAG_SAFETY_ARMED),
                                missed=now - last_heartbeat > MISSED_ARMING_AFTER_S)
                if msg.autopilot == mav_enums.MAV_AUTOPILOT_ARDUPILOTMEGA:
                    s["mode"] = mavutil.mode_string_v10(msg)  # e.g. STABILIZE, QHOVER
                else:  # our own firmware
                    s["mode"] = MODE_NAMES.get(msg.custom_mode, f"Unknown ({msg.custom_mode})")

            elif kind == "ATTITUDE":
                self._streams_logged = False
                s["attitude"] = {
                    "roll": num(math.degrees(msg.roll), 1),
                    "pitch": num(math.degrees(msg.pitch), 1),
                    "yaw": num(math.degrees(msg.yaw) % 360, 1),
                }

            elif kind == "VFR_HUD":
                # No height here: VFR_HUD.alt is above sea level. We show relative_alt, above take-off.
                s["hud"] = {
                    "airspeed": num(msg.airspeed, 1),
                    "groundspeed": num(msg.groundspeed, 1),
                    "climb": num(msg.climb, 1),
                    "heading": msg.heading,
                    "throttle": msg.throttle,
                }

            elif kind == "GLOBAL_POSITION_INT":
                fix = msg.lat != 0 or msg.lon != 0  # 0,0 is what a GPS sends before it has a fix
                s["position"] = {
                    "lat": msg.lat / 1e7 if fix else None,
                    "lon": msg.lon / 1e7 if fix else None,
                    "relative_alt": round(msg.relative_alt / 1000, 1),
                }
                if fix and s["home"] is None:
                    s["home"] = {"lat": msg.lat / 1e7, "lon": msg.lon / 1e7, "from_takeoff": False}

            elif kind == "SYS_STATUS":
                s["battery"] = {
                    "voltage": round(msg.voltage_battery / 1000, 2) if msg.voltage_battery != 65535 else None,
                    "current": round(msg.current_battery / 100, 1) if msg.current_battery >= 0 else None,
                    "remaining": msg.battery_remaining if msg.battery_remaining >= 0 else None,
                }

            elif kind == "SERVO_OUTPUT_RAW":
                s["servos"] = {
                    "motors": [msg.servo1_raw, msg.servo2_raw, msg.servo3_raw],
                    "tilt_deg": [pwm_to_tilt_deg(msg.servo4_raw), pwm_to_tilt_deg(msg.servo5_raw)],
                    "elevons": [msg.servo6_raw, msg.servo7_raw],
                }

            elif kind == "RADIO_STATUS":
                known = {key: None if (v := getattr(msg, key)) == 255 else v for key in ("rssi", "remrssi", "noise")}
                s["radio"] = {**known, "rxerrors": msg.rxerrors}

            elif kind == "NAMED_VALUE_FLOAT":
                name = text_of(msg.name)
                s["payload"][name] = num(msg.value, 2)
                self._last_seen[f"payload.{name}"] = time.monotonic()

        # These add to the message feed (outside the state lock to keep it simple)
        if kind == "STATUSTEXT":
            self._add_message(SEVERITY_LEVEL.get(msg.severity, "info"), text_of(msg.text))
        elif kind == "COMMAND_ACK":
            self._handle_ack(msg)
        elif kind == "HEARTBEAT":
            self._check_armed_as_asked()

    def _ignore(self, sender: tuple[int, int]) -> None:
        """Another aircraft, ground station or computer on the same link must not mix into our readings."""
        if sender not in self._strangers and len(self._strangers) < 20:
            self._strangers.add(sender)
            self._add_message("info", f"Ignoring messages from system {sender[0]}, component {sender[1]}. "
                                      f"Our aircraft is {config.TARGET_SYSTEM}, {config.TARGET_COMPONENT}")

    def _handle_ack(self, msg) -> None:
        if msg.command == mav_enums.MAV_CMD_SET_MESSAGE_INTERVAL:
            return  # our own stream requests. Firmware that ignores them is fine, so don't alarm anyone
        accepted = msg.result == mav_enums.MAV_RESULT_ACCEPTED
        name = self._last_sent_name.get(msg.command)
        if name is None:
            self._add_message("info" if accepted else "caution", f"Command {msg.command}: {self._result(msg)}")
            return
        with self._lock:
            p = self._pending if self._pending and self._pending["command"] == msg.command else None
            if p and p["tries"] == 0:
                return  # we haven't sent this one yet, so it answers an earlier command
            if p and msg.result == mav_enums.MAV_RESULT_IN_PROGRESS:
                # It heard us. Stop repeating and allow more time for the final reply
                p.update(tries=COMMAND_TRIES, next_try=time.monotonic() + 5, give_up_at=time.monotonic() + 5)
                return
            if accepted and msg.command == mav_enums.MAV_CMD_COMPONENT_ARM_DISARM:
                return  # arm and disarm share one id, so only the heartbeat proves which one was done
        self._finish_command(name, accepted, self._result(msg))

    @staticmethod
    def _result(msg) -> str:
        entry = mav_enums.enums["MAV_RESULT"].get(msg.result)
        return entry.name.replace("MAV_RESULT_", "").lower().replace("_", " ") if entry else f"result {msg.result}"

    def _check_armed_as_asked(self) -> None:
        name = self._last_sent_name.get(mav_enums.MAV_CMD_COMPONENT_ARM_DISARM)
        with self._lock:
            sent = self._pending is None or self._pending["tries"] > 0
            done = name is not None and sent and self._state["armed"] == (name == "arm")
        if done:
            self._finish_command(name, True, "accepted")

    def _finish_command(self, name: str, accepted: bool, result: str) -> None:
        """Record the outcome once. A reply that comes after we gave up still counts."""
        with self._lock:
            last = self._state["command"]
            if not last or last["name"] != name or last["status"] not in ("sending", "no_reply"):
                return  # second reply to a command we repeated
            if time.time() - last["time"] > LATE_REPLY_S:
                return  # too old to belong to it, for example disarming by itself after landing
            self._pending = None
            self._state["command"] = {"name": name, "status": "accepted" if accepted else "denied", "time": time.time()}
        self._add_message("info" if accepted else "caution", f"{COMMAND_LABELS[name]}: {result}")

    def _set_armed(self, armed: bool, missed: bool) -> None:
        """Called with the lock held. Arming marks the take-off point and starts the flight timer."""
        s = self._state
        if armed and not s["armed"]:
            if missed:  # armed while we weren't listening, so it may be anywhere by now
                s["armed_at"] = None
                if s["home"]:
                    s["home"] = {**s["home"], "from_takeoff": False}
            else:
                pos = s["position"]
                fresh = time.monotonic() - self._last_seen.get("GLOBAL_POSITION_INT", -math.inf) < config.STALE_AFTER_S
                s["armed_at"] = time.time()
                s["home"] = ({"lat": pos["lat"], "lon": pos["lon"], "from_takeoff": True}
                             if fresh and pos["lat"] is not None else None)
        elif not armed:
            s["armed_at"] = None
        s["armed"] = armed

    def _add_message(self, level: str, text: str) -> None:
        with self._lock:
            self._messages.appendleft({"time": time.time(), "level": level, "text": text})
