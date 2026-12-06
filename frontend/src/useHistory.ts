import { useEffect, useRef, useState } from 'react'
import type { Telemetry } from './types'

export interface Sample {
  t: number // unix seconds
  power: number | null // W
  mode: string | null
  north: number | null // m from home
  east: number | null
}

const WINDOW_S = 300 // keep 5 minutes
const SAMPLE_EVERY_S = 1

/**
 * Keeps a short history in the browser for the power chart and the map track,
 * plus the home position (first fix) and when the aircraft was armed.
 */
export function useHistory(data: Telemetry | null) {
  const [samples, setSamples] = useState<Sample[]>([])
  const [home, setHome] = useState<{ lat: number; lon: number } | null>(null)
  const [armedAt, setArmedAt] = useState<number | null>(null)
  const lastSample = useRef(0)
  const wasArmed = useRef(false)

  useEffect(() => {
    if (!data) return

    if (data.armed && !wasArmed.current) setArmedAt(data.time)
    if (!data.armed && wasArmed.current) setArmedAt(null)
    wasArmed.current = data.armed

    const { lat, lon } = data.position
    let homeNow = home
    if (!homeNow && lat !== null && lon !== null) {
      homeNow = { lat, lon }
      setHome(homeNow)
    }

    if (data.time - lastSample.current < SAMPLE_EVERY_S) return
    lastSample.current = data.time

    const { voltage, current } = data.battery
    let north: number | null = null
    let east: number | null = null
    if (homeNow && lat !== null && lon !== null) {
      north = (lat - homeNow.lat) * 111_320
      east = (lon - homeNow.lon) * 111_320 * Math.cos((lat * Math.PI) / 180)
    }
    const sample: Sample = {
      t: data.time,
      power: voltage !== null && current !== null ? voltage * current : null,
      mode: data.mode,
      north,
      east,
    }
    setSamples((prev) => [...prev.filter((s) => data.time - s.t <= WINDOW_S), sample])
  }, [data, home])

  return { samples, home, armedAt, windowS: WINDOW_S }
}
