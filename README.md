# VTOL Ground Control Station

Ground control station (GCS) for a custom 3-rotor tilt-rotor VTOL drone, built as a summer project.
It receives live telemetry from the aircraft, shows it on a clean dashboard, and sends commands back
(arm/disarm, land, return home).

> 🚧 **Status:** the dashboard works end to end against a mock drone and over the real SiK radios.
> Testing with the real flight controller firmware is next.

---

## How it works

```
Aircraft (STM32, custom firmware)
   │  MAVLink 2 over UART, 57600 baud
   ▼
SiK 915 MHz radio (air)  ~~~ radio link ~~~  SiK radio (ground) ──USB (COM port)── Laptop
                                                                                  │
                                        pymavlink → FastAPI backend → WebSocket → React dashboard
```

| Link | Carries | Hardware |
|---|---|---|
| Telemetry | Flight data + GCS commands | Holybro SiK V3, 915 MHz |
| RC control | Pilot stick inputs (not handled by the GCS) | RadioMaster Pocket + ELRS receiver, 2.4 GHz |
| Video *(planned)* | Camera + payload sensors | Raspberry Pi → WiFi → MediaMTX → WebRTC |

The SiK radios only carry bytes, like a wireless cable. The firmware and the GCS both have to speak
MAVLink and follow [`docs/message-contract.md`](docs/message-contract.md).

## Tech stack

- **Backend:** Python 3.11+, [pymavlink](https://github.com/ArduPilot/pymavlink), FastAPI, Uvicorn
- **Frontend:** React, TypeScript, Vite
- **Testing:** mock drone (pymavlink), end-to-end smoke test, GitHub Actions CI

## Project structure

```
VTOL-gcs/
├── mock_drone/
│   └── mock_drone.py        # Fake flight controller: sends the contract messages, answers commands
├── backend/
│   ├── config.py            # Connection (mock / COM port), baud, rates, timeouts
│   ├── telemetry.py         # Reads MAVLink, keeps latest values, sends commands, records .tlog
│   ├── main.py              # FastAPI: /api/state, /api/health, WebSocket /ws
│   └── recordings/          # Flight recordings (git-ignored)
├── frontend/                # React + TypeScript dashboard (see frontend/README.md)
│   └── src/aircraft.ts      # Aircraft numbers (battery, cruise speed, geofence): update to real specs
├── tests/
│   ├── test_telemetry.py    # Unit tests: MAVLink messages → values the UI shows
│   └── smoke_test.py        # End-to-end test: mock drone → backend → WebSocket
├── docs/
│   ├── message-contract.md  # What the firmware sends and the GCS expects
│   └── software-architecture.drawio
└── .github/workflows/ci.yml # Checks run on every pull request
```

---

## 1. One-time setup

You need **Python 3.11+**, **Node.js 20+** and **Git**. Commands below are for Windows PowerShell;
macOS/Linux equivalents are in comments.

```powershell
git clone https://github.com/Yukino602/VTOL-gcs.git
cd VTOL-gcs

python -m venv .venv
.venv\Scripts\Activate.ps1          # macOS/Linux: source .venv/bin/activate
pip install -r backend/requirements.txt -r mock_drone/requirements.txt

cd frontend
npm install
cd ..
```

If PowerShell refuses to run `Activate.ps1`, allow local scripts once:
`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`

Activate the virtual environment (`.venv\Scripts\Activate.ps1`) in every new terminal that runs Python.

## 2. Run with the mock drone (no hardware)

Use three terminals, all started from the repo folder.

| Terminal | Command | What it does |
|---|---|---|
| 1 | `python mock_drone/mock_drone.py` | Pretend drone on `tcp:127.0.0.1:5760` |
| 2 | `cd backend; uvicorn main:app --reload` | Backend on http://localhost:8000 |
| 3 | `cd frontend; npm run dev` | Dashboard: open http://localhost:5173 |

The mock arms itself after 3 s, climbs to 40 m, transitions to forward flight and circles.
Mock drone options:

| Option | Effect |
|---|---|
| `--no-auto-arm` | Waits on the ground until you press **Hold to arm** |
| `--fault low_battery` | Starts at 22% battery to test the warnings |
| `--fault link_drop` | Goes silent for 8 s every 40 s to test stale data / link lost |
| `--target <connection>` | Where to send MAVLink (see section 4) |

## 3. Run with the real SiK radio

### Find the radio's COM port

1. Plug the **ground** SiK radio into the laptop by USB. Windows installs the FTDI driver by itself.
2. Open **Device Manager** (right-click Start) → **Ports (COM & LPT)**.
3. Find **USB Serial Port (COMx)**. Unplug and replug the radio if unsure: the entry that disappears is the radio.

The number is different on every laptop (COM3, COM5, …). On macOS/Linux it is `/dev/ttyUSB0` or `/dev/tty.usbserial-*`.

### Start the backend on that port

The backend defaults to the mock drone, so tell it to use the radio instead (terminal 2):

```powershell
cd backend
$env:GCS_CONNECTION = "COM3"        # your COM number; macOS/Linux: export GCS_CONNECTION=/dev/ttyUSB0
uvicorn main:app --reload
```

`$env:GCS_CONNECTION` only lasts for that terminal window. Do **not** run the mock drone at the same time.
Start the dashboard as usual (`cd frontend; npm run dev`).

Until the drone side sends MAVLink, the dashboard says **No telemetry**. That is expected.

## 4. Test the radio link without the aircraft

A second laptop can stand in for the flight controller by running the mock drone **into its own SiK radio**:

```
Laptop B: mock drone → SiK radio (air) ~~~ SiK radio (ground) → Laptop A: backend → dashboard
```

On **laptop B** (after the one-time setup, with the air radio plugged in):

```powershell
python mock_drone/mock_drone.py --target COM5,57600   # COM5 = laptop B's radio port, 57600 = radio baud
```

On **laptop A**, run the backend on its radio's COM port (section 3) and the dashboard. Live data should
appear within a few seconds, and **Return home** / **Land here** on laptop A should reach laptop B's mock.

This is the same test the real firmware will go through: if the firmware follows the message contract,
it should look identical.

## 5. SiK radio settings

The radios come as a factory-paired set. **No configuration or extra software is needed.** They link to
each other by themselves when these settings match on both:

| Setting | Value | Notes |
|---|---|---|
| `NETID` | 25 | Network ID. Change on **both** radios if another team nearby uses 25 |
| `MIN_FREQ` / `MAX_FREQ` | 915000 / 928000 kHz | Australian 915–928 MHz band |
| `NUM_CHANNELS` | 50 | |
| `AIR_SPEED` | 64 kbps | Higher = shorter range. Our data needs ~1.2 KB/s, so keep 64 |
| `MAVLINK` | 1 | Radio adds `RADIO_STATUS` (signal strength) to the stream |
| `SERIAL_SPEED` | 57 (57600 baud) | Radio ↔ laptop/flight controller wire. Must match the backend (`GCS_BAUD`) and the firmware UART |

**LEDs:** solid green = linked · blinking green = searching for its partner · red flashing = data passing.

To view or change settings use **Mission Planner** (Initial Setup → Optional Hardware → SiK Radio),
which shows both radios side by side.

## 6. Troubleshooting

| Problem | Cause and fix |
|---|---|
| `[WinError 10013]` or "address already in use" when starting the backend | Port 8000 is taken, usually by another backend that is still running. Close it, or start on another port: `uvicorn main:app --port 8001` |
| Log says `could not open port COM3` | Wrong COM number, or another program (Mission Planner, a serial monitor, a second backend) has the radio open. Only one program can use a COM port at a time. The backend retries every 2 s |
| Dashboard says **Backend offline** | The backend isn't running, or it crashed: check terminal 2 |
| Dashboard says **No telemetry** on the radio | Green LEDs blinking: radios not linked (check power and settings). LEDs solid: the drone side isn't sending MAVLink at 57600 |
| Signal bars show but **No telemetry** | The radios are linked but no MAVLink heartbeat is arriving from the drone side |
| Data arrives as garbage / nothing decodes | Baud mismatch between a radio and the device on its wire, or the sender isn't using MAVLink 2 |

## 7. Checks (run before opening a pull request)

CI runs these on every pull request. To run them locally:

```powershell
cd frontend; npm run lint; npm run build; cd ..   # lint, type check, build
pip install ruff; ruff check backend mock_drone tests
```

Unit tests (nothing needs to be running): `python -m unittest discover tests`

End-to-end smoke test (needs the mock drone started with `--no-auto-arm` and the backend running):

```powershell
python tests/smoke_test.py
```

---

## Configuration

Backend settings live in `backend/config.py` and can be overridden with environment variables:

| Variable | Default | Meaning |
|---|---|---|
| `GCS_CONNECTION` | `tcp:127.0.0.1:5760` | Mock drone, or a COM port (`COM3`, `/dev/ttyUSB0`) |
| `GCS_BAUD` | `57600` | Serial speed for the radio |
| `GCS_PUSH_RATE_HZ` | `10` | Dashboard updates per second |
| `GCS_STALE_AFTER_S` | `2` | Values grey out after this long without an update |
| `GCS_LINK_LOST_AFTER_S` | `3` | "No telemetry" after this long without a heartbeat |
| `GCS_RECORD_DIR` | `backend/recordings` | Where `.tlog` recordings go |

Every session is recorded to `backend/recordings/flight_*.tlog`, which opens in QGroundControl and MAVExplorer.

Aircraft numbers used by the dashboard (battery, cruise speed, height limit, geofence, endurance target) are
in `frontend/src/aircraft.ts`. Several are placeholders until the real specs are known.

## MAVLink message contract

The firmware and the GCS both build to this list. See [`docs/message-contract.md`](docs/message-contract.md) for full details.

| Data | Message | Rate |
|---|---|---|
| Alive / armed / mode | `HEARTBEAT` | 1 Hz |
| Roll, pitch, yaw | `ATTITUDE` | 10 Hz |
| Airspeed, throttle, heading | `VFR_HUD` | 5 Hz |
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
- [x] Stale-data warnings (greyed out after 2 s without updates)
- [x] Commands: hold-to-arm/disarm, land, return home
- [x] Mockup-level UI: attitude horizon, speed/height tapes, tilt dial, map, power by phase
- [x] CI: lint, type check, build, end-to-end smoke test
- [x] SiK radios detected and linked on the bench
- [ ] Radio link test with the mock drone on a second laptop
- [ ] Bench test with the real flight controller firmware
- [ ] Range test
- [ ] Log replay
- [ ] Live video panel

## Safety

This GCS is for **monitoring and high-level commands only**. Manual control always goes through
the RC link. Flights follow CASA rules: below 120 m (team limit 100 m), within visual line of sight.
