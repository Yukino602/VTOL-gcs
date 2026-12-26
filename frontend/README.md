# Frontend

React + TypeScript dashboard, built with Vite.

```bash
npm install
npm run dev      # http://localhost:5173 (forwards /ws and /api to the backend on :8000)
npm run build    # type-check + production build
npm run lint
```

## Where things are

| File | What it does |
|---|---|
| `src/useTelemetry.ts` | The one WebSocket to the backend. Gives `data`, `sendCommand()` and `isStale()` |
| `src/types.ts` | Shape of the telemetry snapshot (matches `backend/telemetry.py`) |
| `src/useHistory.ts` | Keeps recent samples for the charts and map trail |
| `src/useTheme.ts` | Night view (default) and day view for direct sun |
| `src/aircraft.ts` | Aircraft numbers: battery, cruise speed, limits |
| `src/components/Header.tsx` | Top bar: armed state, mode, link status, commands |
| `src/components/HoldButton.tsx` | Press-and-hold button for dangerous commands |
| `src/components/HeroView.tsx` | Big view: Aircraft (3D), Camera or Map, plus the flight numbers |
| `src/components/SidePanels.tsx` | Alerts, rotor tilt, battery, efficiency |
| `src/components/DetailsTabs.tsx` | Power, motors, payload sensors, flight log |
| `src/index.css` | Colours for both views, and layout |

### The 3D aircraft (`src/components/aircraft/`)

| File | What it does |
|---|---|
| `parts.ts` | The clickable parts: name, purpose, live readings, product, and whether we bought it. **Edit this when we choose or buy a part** |
| `geometry.ts` | Shapes of the wing, body, tail, legs and propellers, in metres |
| `Hardware.tsx` | Parts seen from outside: motors, tilt servos, GPS, camera |
| `Electronics.tsx` | Parts seen with "See inside": battery, boards, radio, receiver, tray, wiring. Sizes in millimetres |
| `kit.ts` | Building blocks for those: chips, connectors, wires |
| `prints.ts` | Board artwork, chip markings and labels |
| `Finish.tsx`, `textures.ts` | Materials (foam, carbon, metal) and the printed labels, drawn in code so they work offline |
| `highlight.ts` | Which part is hovered or selected |
| `VtolModel.tsx` | Assembles the model and moves it from live telemetry |
| `AircraftStage.tsx` | Camera, lights, compass floor, markers |
| `PartCard.tsx` | The card that opens when you pick a part |

The model is built in code from the report's numbers (1.5 m wingspan, 18 inch props) and published component
sizes. The body shape is an estimate, not our CAD, and parts tagged "Not chosen yet" are stand-ins.
The wiring and the layout of our own board are only illustrations: **don't wire the aircraft from this model**. Rotor and elevon positions come from `SERVO_OUTPUT_RAW`, so they show what the flight
controller *asked for*, and they assume our firmware's servo order.

A card greys out ("No recent data") when its MAVLink message hasn't arrived for 2 s.
