import { useEffect, useMemo, useRef, useState } from 'react'
import type { Telemetry } from './types'

export interface Sample {
  t: number // unix seconds
  power: number | null // W
  mode: string | null
  tilt: number | null // deg, front rotors
  lat: number | null
  lon: number | null
}
export interface Place {
  north: number // m from home
  east: number
}

const WINDOW_S = 300 // keep 5 minutes
const SAMPLE_EVERY_S = 1
const GAP_S = 3

export function fromHome(home: Telemetry['home'] | undefined, lat: number | null | undefined, lon: number | null | undefined): Place | null {
  if (!home || lat == null || lon == null) return null
  const east = (lon - home.lon) * 111_320 * Math.cos((lat * Math.PI) / 180)
  return { north: (lat - home.lat) * 111_320, east }
}

/** Splits samples into unbroken runs, so charts don't draw a line across time we have no data for. */
export function unbroken<T>(samples: Sample[], pick: (s: Sample) => T | null): (T & { t: number })[][] {
  const runs: (T & { t: number })[][] = []
  let lastT = -Infinity
  for (const s of samples) {
    const value = pick(s)
    if (value === null) continue
    if (s.t - lastT > GAP_S) runs.push([])
    runs[runs.length - 1].push({ ...value, t: s.t })
    lastT = s.t
  }
  return runs
}

/** Short history in the browser for the power chart and the map track. Old readings are not recorded. */
export function useHistory(data: Telemetry | null, isStale: (m: string) => boolean) {
  const [samples, setSamples] = useState<Sample[]>([])
  const lastSample = useRef(0)

  useEffect(() => {
    if (!data || Math.abs(data.time - lastSample.current) < SAMPLE_EVERY_S) return
    lastSample.current = data.time
    const { voltage, current } = data.battery
    const powerKnown = !isStale('SYS_STATUS') && voltage !== null && current !== null
    const placeKnown = !isStale('GLOBAL_POSITION_INT')
    const sample: Sample = {
      t: data.time,
      power: powerKnown ? voltage * current : null,
      mode: data.mode,
      tilt: data.servos.tilt_deg[0] ?? data.servos.tilt_deg[1] ?? null,
      lat: placeKnown ? data.position.lat : null,
      lon: placeKnown ? data.position.lon : null,
    }
    setSamples((prev) => [...prev.filter((s) => s.t < data.time && data.time - s.t <= WINDOW_S), sample])
  }, [data, isStale])

  const { lat, lon } = data?.home ?? {}
  const track = useMemo(() => {
    const home = lat === undefined || lon === undefined ? null : { lat, lon, from_takeoff: true }
    return unbroken(samples, (s) => fromHome(home, s.lat, s.lon))
  }, [samples, lat, lon])

  return { samples, track, windowS: WINDOW_S }
}
