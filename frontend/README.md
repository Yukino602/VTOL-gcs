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
| `src/components/StatusBar.tsx` | Top bar: armed state, mode, link status, commands |
| `src/components/HoldButton.tsx` | Press-and-hold button for dangerous commands |
| `src/components/Cards.tsx` | Flight, battery, rotors, position, payload, link, messages |
| `src/index.css` | Daylight theme colours and layout |

A card greys out ("No recent data") when its MAVLink message hasn't arrived for 2 s.
