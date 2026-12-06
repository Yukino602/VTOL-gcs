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
├── mock_drone/
│   └── mock_drone.py      # Fake flight controller: sends the contract messages, answers commands
├── backend/
│   ├── config.py          # Connection (mock / COM port), rates, timeouts
│   ├── telemetry.py       # Reads MAVLink, keeps latest values, sends commands, records .tlog
│   ├── main.py            # FastAPI: /api/state, /api/health, WebSocket /ws
│   └── recordings/        # Flight recordings (git-ignored)
├── frontend/              # React + TypeScript dashboard (see frontend/README.md)
└── docs/
    └── message-contract.md  # What the firmware sends and the GCS expects
```

## Getting started

You need **Python 3.11+** and **Node.js 20+**. Run each part in its own terminal.

### 0. One-time setup
```bash
python -m venv .venv
# Windows:      .venv\Scripts\activate
# macOS/Linux:  source .venv/bin/activate
pip install -r backend/requirements.txt
cd frontend && npm install
```

### 1. Mock drone (terminal 1)
```bash
python mock_drone/mock_drone.py
```
It takes off, transitions to forward flight and circles. Options:
`--fault low_battery`, `--fault link_drop`, `--no-auto-arm`.

### 2. Backend (terminal 2)
```bash
cd backend
uvicorn main:app --reload       # http://localhost:8000/api/state, WebSocket at /ws
```

### 3. Frontend (terminal 3)
```bash
cd frontend
npm run dev                     # open http://localhost:5173
```

### Using the real radio
Plug in the SiK ground radio and point the backend at its port instead of the mock drone:
```bash
# Windows (PowerShell)
$env:GCS_CONNECTION = "COM5"; uvicorn main:app
# macOS/Linux
GCS_CONNECTION=/dev/ttyUSB0 uvicorn main:app
```
Other settings (baud, stale timeout, recording folder) are in `backend/config.py`.
Every session is recorded to `backend/recordings/*.tlog`, which also opens in QGroundControl.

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

- [x] Mock drone sending the full message set
- [x] Backend: MAVLink → WebSocket, flight recording
- [x] Starter dashboard: flight, battery, rotors, position, payload, link, messages
- [x] Stale-data warnings (greyed out after 2 s without updates)
- [x] Commands: hold-to-arm/disarm, land, return home
- [ ] Mockup-level UI: video hero, speed/height tapes, attitude indicator, tilt dial, map
- [ ] Log replay
- [ ] Test with real SiK radios and flight controller
- [ ] Live video panel

## Safety

This GCS is for **monitoring and high-level commands only**. Manual control always goes through
the RC link. Flights follow CASA rules: below 120 m (team limit 100 m), within visual line of sight.
