# VTOL Ground Control Station

Ground control station (GCS) for a custom 3-rotor tilt-rotor VTOL drone, built as a summer project.
It receives live telemetry from the aircraft, shows it on a clean dashboard, and sends commands back
(arm/disarm, land, return home).

> 🚧 **Status:** early development. The UI is built against a mock drone until the hardware is ready.

---

## How it works

```
Aircraft (STM32, custom firmware)
   │  MAVLink 2 over UART
   ▼
SiK 915 MHz telemetry radio (air)  ~~~ radio ~~~  SiK radio (ground) ──USB── Laptop
                                                                          │
                                         pymavlink → FastAPI backend → WebSocket → React dashboard
```

| Link | Carries | Hardware |
|---|---|---|
| Telemetry | Flight data + GCS commands | Holybro SiK V3, 915 MHz |
| RC control | Pilot stick inputs (not handled by the GCS) | RadioMaster Pocket + ELRS receiver, 2.4 GHz |
| Video *(planned)* | Camera + payload sensors | Raspberry Pi → WiFi → MediaMTX → WebRTC |

## Tech stack

- **Backend:** Python 3.11+, [pymavlink](https://github.com/ArduPilot/pymavlink), FastAPI, Uvicorn
- **Frontend:** React, TypeScript, Vite
- **Testing:** mock drone script (pymavlink), QGroundControl as a reference tool

## Project structure

```
vtol-gcs/
├── mock_drone/   # Fake drone that sends MAVLink messages for development
├── backend/      # Reads MAVLink, serves live data over WebSocket, records flights
├── frontend/     # React dashboard
└── docs/         # Message contract, design notes
```

## Getting started

### 1. Mock drone
```bash
cd mock_drone
pip install -r requirements.txt
python mock_drone.py            # sends MAVLink to udp:127.0.0.1:14550
```

### 2. Backend
```bash
cd backend
pip install -r requirements.txt
uvicorn main:app --reload       # http://localhost:8000, WebSocket at /ws
```

### 3. Frontend
```bash
cd frontend
npm install
npm run dev                     # http://localhost:5173
```

To use the real radio instead of the mock drone, set the connection in the backend config,
e.g. `COM5` at `57600` baud (Windows) or `/dev/ttyUSB0` (Linux/macOS).

## MAVLink message contract

The firmware and the GCS both build to this list. See `docs/` for full details.

| Data | Message | Rate |
|---|---|---|
| Alive / armed / mode | `HEARTBEAT` | 1 Hz |
| Roll, pitch, yaw | `ATTITUDE` | 10 Hz |
| Airspeed, altitude, throttle, heading | `VFR_HUD` | 5 Hz |
| GPS position | `GLOBAL_POSITION_INT` | 5 Hz |
| Battery voltage, current, % | `SYS_STATUS` | 2 Hz |
| Motor and servo outputs | `SERVO_OUTPUT_RAW` | 5 Hz |
| Link quality | `RADIO_STATUS` | 1 Hz |
| Payload sensor values | `NAMED_VALUE_FLOAT` | 1–2 Hz |
| Warnings | `STATUSTEXT` | On event |
| Commands (land, return home, arm) | `COMMAND_LONG` | When sent |

## Roadmap

- [ ] Mock drone sending the full message set
- [ ] Backend: MAVLink → WebSocket, flight recording
- [ ] Dashboard: battery, attitude, speed/height tapes, map, alerts
- [ ] Stale-data warnings (greyed out after 2 s without updates)
- [ ] Commands: hold-to-disarm, land, return home
- [ ] Log replay
- [ ] Test with real SiK radios and flight controller
- [ ] Live video panel

## Safety

This GCS is for **monitoring and high-level commands only**. Manual control always goes through
the RC link. Flights follow CASA rules: below 120 m (team limit 100 m), within visual line of sight.
