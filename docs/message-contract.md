# MAVLink message contract

This is the agreement between the **flight firmware** (STM32) and the **ground station**.
Both sides build to this file. If you change it, tell the other side and update both.

- Protocol: **MAVLink 2**, `common` dialect
- Aircraft: system ID `1`, component ID `1` (autopilot)
- The ground station ignores messages from any other system or component ID (except the radio's own `RADIO_STATUS`)
- Ground station: system ID `255`, component ID `190` (GCS)
- Link: SiK 915 MHz radio, **57600 baud**, 8N1, no flow control

## Messages: aircraft → ground

| Data | Message | Rate | Fields used / units |
|---|---|---|---|
| Alive, armed, flight mode | `HEARTBEAT` | 1 Hz | `type = MAV_TYPE_VTOL_TILTROTOR`, `autopilot = MAV_AUTOPILOT_GENERIC`, armed = `base_mode & MAV_MODE_FLAG_SAFETY_ARMED`, mode = `custom_mode` (see below) |
| Attitude | `ATTITUDE` | 10 Hz | `roll`, `pitch`, `yaw` in **radians** |
| Speed / heading | `VFR_HUD` | 5 Hz | `airspeed`, `groundspeed` m/s · `climb` m/s · `heading` deg · `throttle` % |
| GPS position | `GLOBAL_POSITION_INT` | 5 Hz | `lat`, `lon` in **degE7** · `relative_alt` in **mm** above the take-off point (the height we show, and the height limit) · `hdg` in cdeg. Send `lat` = `lon` = 0 until there is a fix |
| Battery | `SYS_STATUS` | 2 Hz | `voltage_battery` **mV** · `current_battery` **cA** (10 mA) · `battery_remaining` % |
| Motor / servo outputs | `SERVO_OUTPUT_RAW` | 5 Hz | PWM µs, channel map below |
| Link quality | `RADIO_STATUS` | 1 Hz | Sent by the SiK radio itself, not the firmware |
| Payload sensor values | `NAMED_VALUE_FLOAT` | 1–2 Hz | `name` (max 10 chars), `value` |
| Warnings / events | `STATUSTEXT` | On event | `severity`, `text` (max 50 chars) |
| Command reply | `COMMAND_ACK` | On command | `command`, `result` |

## Messages: ground → aircraft

| Action | Message | Command | Params |
|---|---|---|---|
| Arm / disarm | `COMMAND_LONG` | `MAV_CMD_COMPONENT_ARM_DISARM` (400) | `param1`: 1 = arm, 0 = disarm |
| Land here | `COMMAND_LONG` | `MAV_CMD_NAV_LAND` (21) | none |
| Return home | `COMMAND_LONG` | `MAV_CMD_NAV_RETURN_TO_LAUNCH` (20) | none |
| GCS heartbeat | `HEARTBEAT` | 1 Hz | `type = MAV_TYPE_GCS`. The firmware uses this to detect telemetry loss (> 5 s) |

The firmware must reply to every `COMMAND_LONG` with a `COMMAND_ACK`. The ground station repeats a command
up to 3 times, 1 s apart, until it gets the reply, so receiving the same command twice must be harmless.

## Flight modes (`HEARTBEAT.custom_mode`)

| Value | Mode |
|---|---|
| 0 | Hover |
| 1 | Transition to forward |
| 2 | Forward flight |
| 3 | Transition to hover |
| 4 | Land |
| 5 | Return home |

## Servo channel map (`SERVO_OUTPUT_RAW`)

| Channel | Output | Notes |
|---|---|---|
| `servo1_raw` | Front-left motor | 1000 = stop, 2000 = full |
| `servo2_raw` | Front-right motor | |
| `servo3_raw` | Rear motor | |
| `servo4_raw` | Left tilt servo | 1000 µs = 0° (rotor vertical, hover), 2000 µs = 90° (forward) |
| `servo5_raw` | Right tilt servo | Same as left |
| `servo6_raw` | Left elevon | 1500 = centre |
| `servo7_raw` | Right elevon | 1500 = centre |

## Bandwidth

About 1.1 kB/s in total. The serial port at 57600 baud can carry at most 5.76 kB/s.
Video is **not** sent on this link (see the README).
