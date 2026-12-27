// Aircraft and mission numbers the UI needs. Change these when the real values are known.
export const AIRCRAFT = {
  name: 'Tri-VTOL 1',
  cruiseSpeed: 16, // m/s, magenta bug on the airspeed tape
  heightLimit: 100, // m, team limit (CASA max is 120 m)
  reservePct: 25, // % battery kept for landing
  batteryCells: 12,
  batteryCapacityAh: 10,
  weakRssi: 60, // telemetry signal below this is weak (SiK scale, 0 to 255)
  geofenceM: 500, // m radius around home, drawn on the map
  enduranceTargetMin: [90, 120] as const,
}

export const NOMINAL_PACK_V = AIRCRAFT.batteryCells * 3.7
export const PACK_WH = NOMINAL_PACK_V * AIRCRAFT.batteryCapacityAh
