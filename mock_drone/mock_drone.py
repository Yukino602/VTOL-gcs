"""Mock drone: pretends to be the VTOL's flight controller.

It sends the exact MAVLink messages listed in docs/message-contract.md, at the
same rates, so the ground station can be built before the real hardware exists.
It also answers ground station commands (arm, disarm, land, return home).

Run:
    python mock_drone.py                      # normal flight
    python mock_drone.py --fault low_battery  # starts with a nearly flat battery
    python mock_drone.py --fault link_drop    # goes silent for 8 s every 40 s
    python mock_drone.py --no-auto-arm        # waits on the ground for an arm command
"""

from __future__ import annotations

import argparse
import math
import os
import random
import time

os.environ.setdefault("MAVLINK20", "1")  # must be set before importing mavutil
from pymavlink import mavutil  # noqa: E402

mav_enums = mavutil.mavlink

# --- Contract values (keep in sync with docs/message-contract.md) ----------
MODE_HOVER = 0
MODE_TRANSITION_FWD = 1
MODE_FORWARD = 2
MODE_TRANSITION_BACK = 3
MODE_LAND = 4
MODE_RTL = 5
MODE_NAMES = {
    MODE_HOVER: "Hover",
    MODE_TRANSITION_FWD: "Transition to forward",
    MODE_FORWARD: "Forward flight",
    MODE_TRANSITION_BACK: "Transition to hover",
    MODE_LAND: "Land",
    MODE_RTL: "Return home",
}
FORCE_DISARM_MAGIC = 21196  # same convention as ArduPilot/PX4
GCS_SYSTEM_ID = 255

# --- Made-up but plausible aircraft numbers -------------------------------
CRUISE_SPEED = 16.0       # m/s
TARGET_ALT = 40.0         # m
ORBIT_RADIUS = 300.0      # m
BATTERY_CELLS = 12
BATTERY_CAPACITY_AH = 10.0
G = 9.81

# Default home: the ArduPilot SITL test location. Change with --home.
DEFAULT_HOME = (-35.363261, 149.165230)


class MockDrone:
    def __init__(self, home: tuple[float, float], auto_arm: bool, fault: str):
        self.home_lat, self.home_lon = home
        self.lat, self.lon = home
        self.auto_arm = auto_arm
        self.gcs_since: float | None = None  # when a ground station first said hello
        self.fault = fault

        self.armed = False
        self.mode = MODE_HOVER
        self.alt = 0.0           # m above home
        self.climb = 0.0         # m/s
        self.airspeed = 0.0      # m/s
        self.heading = 0.0       # rad, 0 = north
        self.roll = 0.0
        self.pitch = 0.0
        self.tilt = 0.0          # deg, 0 = rotors vertical, 90 = forward
        self.current = 0.5       # A
        self.battery = 0.22 if fault == "low_battery" else 1.0  # 0..1
        self.low_battery_warned = False
        self.hover_time = 0.0
        self.pending_text: list[tuple[int, str]] = []

    # ------------------------------------------------------------------
    def say(self, text: str, severity: int = mav_enums.MAV_SEVERITY_INFO) -> None:
        self.pending_text.append((severity, text[:50]))
        print(f"[drone] {text}")

    def set_mode(self, mode: int) -> None:
        if mode != self.mode:
            self.mode = mode
            self.say(f"Mode: {MODE_NAMES[mode]}")

    def arm(self) -> bool:
        if self.armed:
            return True
        self.armed = True
        self.mode = MODE_HOVER
        self.hover_time = 0.0
        self.say("Armed")
        return True

    def disarm(self, force: bool) -> bool:
        if self.alt > 0.5 and not force:
            self.say("Disarm refused: in the air", mav_enums.MAV_SEVERITY_WARNING)
            return False
        self.armed = False
        self.alt = 0.0
        self.airspeed = 0.0
        self.tilt = 0.0
        self.say("Disarmed" + (" (forced)" if force else ""), mav_enums.MAV_SEVERITY_NOTICE)
        return True

    # ------------------------------------------------------------------
    def update(self, dt: float, t: float) -> None:
        if not self.armed:
            if self.auto_arm and self.gcs_since is not None and t - self.gcs_since > 3.0 and self.battery > 0.05:
                self.auto_arm = False
                self.arm()
            self.current = 0.5
            self.climb = 0.0
            self.roll = self.pitch = 0.0
            self._drain_battery(dt)
            return

        if self.mode == MODE_HOVER:
            self._hover(dt)
        elif self.mode == MODE_TRANSITION_FWD:
            self.tilt = min(90.0, self.tilt + 6.0 * dt)
            self.airspeed = min(CRUISE_SPEED, self.airspeed + 1.1 * dt)
            self.current = 55.0
            self._hold_alt(dt)
            if self.tilt >= 90.0 and self.airspeed >= CRUISE_SPEED - 0.5:
                self.set_mode(MODE_FORWARD)
        elif self.mode == MODE_FORWARD:
            self._forward_orbit(dt)
        elif self.mode == MODE_TRANSITION_BACK:
            self.tilt = max(0.0, self.tilt - 8.0 * dt)
            self.airspeed = max(0.0, self.airspeed - 1.5 * dt)
            self.current = 50.0
            self.roll *= 0.9
            self._hold_alt(dt)
            if self.tilt <= 0.0 and self.airspeed <= 0.5:
                self.set_mode(MODE_LAND)
        elif self.mode == MODE_LAND:
            self._land(dt)
        elif self.mode == MODE_RTL:
            self._return_home(dt)

        self._move(dt)
        self._drain_battery(dt)

        if self.battery < 0.25 and not self.low_battery_warned:
            self.low_battery_warned = True
            self.say("Battery low: landing reserve reached", mav_enums.MAV_SEVERITY_WARNING)

    # --- flight phases ------------------------------------------------
    def _hover(self, dt: float) -> None:
        self.current = 45.0
        self.airspeed = max(0.0, self.airspeed - 1.0 * dt)
        self.roll = 0.02 * math.sin(time.time())
        self.pitch = 0.02 * math.cos(time.time() * 0.7)
        if self.alt < TARGET_ALT:
            self.climb = 2.0
            self.alt = min(TARGET_ALT, self.alt + self.climb * dt)
        else:
            self.climb = 0.0
            self.hover_time += dt
            if self.hover_time > 5.0:
                self.set_mode(MODE_TRANSITION_FWD)

    def _hold_alt(self, dt: float) -> None:
        self.climb = (TARGET_ALT - self.alt) * 0.5
        self.alt += self.climb * dt

    def _forward_orbit(self, dt: float) -> None:
        self.current = 15.0 + random.uniform(-1.0, 1.0)
        self.airspeed = CRUISE_SPEED + random.uniform(-0.4, 0.4)
        turn_rate = self.airspeed / ORBIT_RADIUS
        self.heading = (self.heading + turn_rate * dt) % (2 * math.pi)
        self.roll = math.atan(self.airspeed**2 / (G * ORBIT_RADIUS))
        self.pitch = 0.03
        self._hold_alt(dt)

    def _land(self, dt: float) -> None:
        if self.tilt > 0.0 or self.airspeed > 0.5:
            self.set_mode(MODE_TRANSITION_BACK)
            return
        self.current = 40.0
        self.roll = self.pitch = 0.0
        self.climb = -1.0
        self.alt = max(0.0, self.alt + self.climb * dt)
        if self.alt <= 0.0:
            self.say("Landed")
            self.disarm(force=True)

    def _return_home(self, dt: float) -> None:
        north, east = self._offset_from_home()
        distance = math.hypot(north, east)
        if distance < 40.0:
            self.say("Home reached, landing")
            self.set_mode(MODE_LAND)
            return
        if self.tilt < 90.0:  # still hovering: fly home slowly in hover mode
            self.airspeed = min(5.0, self.airspeed + 1.0 * dt)
            self.current = 45.0
        else:
            self.airspeed = CRUISE_SPEED
            self.current = 15.0
        target = math.atan2(-east, -north) % (2 * math.pi)
        diff = (target - self.heading + math.pi) % (2 * math.pi) - math.pi
        self.heading = (self.heading + max(-0.15, min(0.15, diff)) * dt * 5) % (2 * math.pi)
        self.roll = max(-0.5, min(0.5, diff))
        self._hold_alt(dt)

    # --- helpers ------------------------------------------------------
    def _move(self, dt: float) -> None:
        dist = self.airspeed * dt
        north = dist * math.cos(self.heading)
        east = dist * math.sin(self.heading)
        self.lat += north / 111_320.0
        self.lon += east / (111_320.0 * math.cos(math.radians(self.lat)))

    def _offset_from_home(self) -> tuple[float, float]:
        north = (self.lat - self.home_lat) * 111_320.0
        east = (self.lon - self.home_lon) * 111_320.0 * math.cos(math.radians(self.lat))
        return north, east

    def _drain_battery(self, dt: float) -> None:
        self.battery = max(0.0, self.battery - self.current * dt / 3600.0 / BATTERY_CAPACITY_AH)

    @property
    def voltage(self) -> float:
        per_cell = 3.5 + 0.7 * self.battery  # 4.2 V full, 3.5 V empty
        return BATTERY_CELLS * per_cell - self.current * 0.01  # small sag under load

    @property
    def throttle(self) -> int:
        return int(min(100, self.current / 60.0 * 100)) if self.armed else 0

    def servo_pwm(self) -> list[int]:
        if not self.armed:
            motors = [1000, 1000, 1000]
        else:
            front = int(1000 + self.throttle * 10)
            rear = 1000 if self.tilt >= 90.0 else int(1000 + self.throttle * 10 * (1 - self.tilt / 90.0))
            motors = [front, front, rear]
        tilt_pwm = int(1000 + self.tilt / 90.0 * 1000)
        elevon = int(1500 + self.roll * 300)
        return motors + [tilt_pwm, tilt_pwm, elevon, 3000 - elevon, 0]


# ----------------------------------------------------------------------
def handle_commands(conn, drone: MockDrone, lost: bool) -> None:
    while True:
        msg = conn.recv_match(type="COMMAND_LONG", blocking=False)
        if msg is None:
            return
        if lost:
            continue  # the radio link is down, so the command never arrives
        cmd = msg.command
        ok = True
        if cmd == mav_enums.MAV_CMD_COMPONENT_ARM_DISARM:
            if msg.param1 >= 0.5:
                ok = drone.arm()
            else:
                ok = drone.disarm(force=int(msg.param2) == FORCE_DISARM_MAGIC)
        elif cmd == mav_enums.MAV_CMD_NAV_LAND:
            ok = drone.armed
            if ok:
                drone.set_mode(MODE_LAND)
        elif cmd == mav_enums.MAV_CMD_NAV_RETURN_TO_LAUNCH:
            ok = drone.armed
            if ok:
                drone.set_mode(MODE_RTL)
        else:
            conn.mav.command_ack_send(cmd, mav_enums.MAV_RESULT_UNSUPPORTED)
            continue
        result = mav_enums.MAV_RESULT_ACCEPTED if ok else mav_enums.MAV_RESULT_DENIED
        conn.mav.command_ack_send(cmd, result)


def send_telemetry(conn, drone: MockDrone, t: float, due) -> None:
    mav = conn.mav
    boot_ms = int(t * 1000)

    if due("heartbeat", 1.0):
        base_mode = mav_enums.MAV_MODE_FLAG_CUSTOM_MODE_ENABLED
        if drone.armed:
            base_mode |= mav_enums.MAV_MODE_FLAG_SAFETY_ARMED
        status = mav_enums.MAV_STATE_ACTIVE if drone.armed else mav_enums.MAV_STATE_STANDBY
        mav.heartbeat_send(mav_enums.MAV_TYPE_VTOL_TILTROTOR, mav_enums.MAV_AUTOPILOT_GENERIC,
                           base_mode, drone.mode, status)

    if due("attitude", 10.0):
        mav.attitude_send(boot_ms, drone.roll, drone.pitch, drone.heading, 0.0, 0.0, 0.0)

    if due("vfr_hud", 5.0):
        mav.vfr_hud_send(drone.airspeed, drone.airspeed, int(math.degrees(drone.heading)) % 360,
                         drone.throttle, drone.alt, drone.climb)

    if due("position", 5.0):
        vn = drone.airspeed * math.cos(drone.heading)
        ve = drone.airspeed * math.sin(drone.heading)
        mav.global_position_int_send(
            boot_ms, int(drone.lat * 1e7), int(drone.lon * 1e7),
            int((584.0 + drone.alt) * 1000), int(drone.alt * 1000),
            int(vn * 100), int(ve * 100), int(-drone.climb * 100),
            int(math.degrees(drone.heading) * 100) % 36000)

    if due("sys_status", 2.0):
        sensors = (mav_enums.MAV_SYS_STATUS_SENSOR_3D_GYRO | mav_enums.MAV_SYS_STATUS_SENSOR_3D_ACCEL
                   | mav_enums.MAV_SYS_STATUS_SENSOR_ABSOLUTE_PRESSURE | mav_enums.MAV_SYS_STATUS_SENSOR_GPS)
        mav.sys_status_send(sensors, sensors, sensors, 250, int(drone.voltage * 1000),
                            int(drone.current * 100), int(drone.battery * 100), 0, 0, 0, 0, 0, 0)

    if due("servo", 5.0):
        pwm = drone.servo_pwm()
        mav.servo_output_raw_send(int(t * 1e6) & 0xFFFFFFFF, 0, *pwm)  # 32-bit field, wraps every 71 min

    if due("radio", 1.0):
        rssi = random.randint(150, 200)
        mav.radio_status_send(rssi, rssi - random.randint(0, 15), 100, 40, 42, 0, 0)

    if due("payload", 1.0):
        mav.named_value_float_send(boot_ms, b"temp_c", 24.0 + random.uniform(-0.3, 0.3))
        mav.named_value_float_send(boot_ms, b"humidity", 51.0 + random.uniform(-1.0, 1.0))
        mav.named_value_float_send(boot_ms, b"lidar_m", max(0.0, drone.alt + random.uniform(-0.2, 0.2)))

    while drone.pending_text:
        severity, text = drone.pending_text.pop(0)
        mav.statustext_send(severity, text.encode())


def main() -> None:
    parser = argparse.ArgumentParser(description="Mock VTOL flight controller (MAVLink 2)")
    # TCP server on 5760 (same as ArduPilot SITL). The backend connects to it as a client.
    # UDP "udpout" is avoided because pymavlink binds the same port on Windows and clashes.
    parser.add_argument("--target", default="tcpin:127.0.0.1:5760",
                        help="pymavlink connection string (default: %(default)s)")
    parser.add_argument("--fault", choices=["none", "low_battery", "link_drop"], default="none")
    parser.add_argument("--no-auto-arm", action="store_true", help="wait for an arm command")
    parser.add_argument("--home", type=float, nargs=2, metavar=("LAT", "LON"), default=DEFAULT_HOME)
    args = parser.parse_args()

    conn = mavutil.mavlink_connection(args.target, source_system=1, source_component=1)
    drone = MockDrone(tuple(args.home), auto_arm=not args.no_auto_arm, fault=args.fault)
    print(f"[drone] MAVLink on {args.target} (fault: {args.fault}). Waiting for the backend. Ctrl+C to stop.")

    start = time.monotonic()
    last_sent: dict[str, float] = {}
    tick = 1.0 / 50.0  # 50 Hz simulation
    previous = start

    try:
        while True:
            now = time.monotonic()
            t = now - start
            dt = now - previous
            previous = now

            def due(name: str, rate_hz: float, now: float = now) -> bool:
                if now - last_sent.get(name, 0.0) >= 1.0 / rate_hz:
                    last_sent[name] = now
                    return True
                return False

            silent = args.fault == "link_drop" and (t % 40.0) > 32.0
            handle_commands(conn, drone, lost=silent)
            if drone.gcs_since is None and GCS_SYSTEM_ID in conn.sysid_state:
                drone.gcs_since = t
            drone.update(dt, t)

            if not silent:
                send_telemetry(conn, drone, t, due)

            time.sleep(max(0.0, tick - (time.monotonic() - now)))
    except KeyboardInterrupt:
        print("\n[drone] Stopped.")


if __name__ == "__main__":
    main()
