import { useLayoutEffect, useRef, useState } from 'react'
import { AIRCRAFT } from '../aircraft'
import type { Place } from '../useHistory'

interface MapViewProps {
  track: Place[][]
  place: Place | null
  heading: number | null
  /** The position is old, so say so */
  stale: boolean
  compact?: boolean
}

const RING_STEPS = [100, 200, 500, 1_000, 2_000, 5_000, 10_000, 20_000, 50_000]

/**
 * Offline map: home in the middle, geofence ring, flown track and the aircraft.
 * No map tiles yet, so it works at a field with no internet.
 * Drawn at the real size of its box, so nothing is cut off on phones or wide screens.
 */
export function MapView({ track, place, heading, stale, compact = false }: MapViewProps) {
  const svg = useRef<SVGSVGElement>(null)
  const [{ w, h }, setSize] = useState({ w: 800, h: 450 })
  useLayoutEffect(() => {
    const el = svg.current!
    const measure = () => el.clientWidth > 0 && setSize({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const watcher = new ResizeObserver(measure)
    watcher.observe(el)
    return () => watcher.disconnect()
  }, [])

  const distance = place && Math.hypot(place.north, place.east)
  const farthest = Math.max(AIRCRAFT.geofenceM, distance ?? 0, ...track.flat().map((s) => Math.hypot(s.north, s.east)))
  const scale = (Math.min(w, h) / 2 - (compact ? 6 : 30)) / (farthest * 1.05) // px per metre
  const px = (p: Place) => w / 2 + p.east * scale
  const py = (p: Place) => h / 2 - p.north * scale
  const icon = compact ? 0.35 : 0.6

  const ringStep = RING_STEPS.find((step) => farthest / step <= 7) ?? farthest / 4
  const rings: number[] = []
  for (let r = ringStep; r < farthest * 1.1; r += ringStep) rings.push(r)

  let caption = 'Waiting for GPS position'
  if (distance !== null) caption = `${stale ? 'Last known: ' : ''}${Math.round(distance)} m from home · geofence ${AIRCRAFT.geofenceM} m`

  return (
    <svg ref={svg} className="mapview" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`Map: ${caption}`}>
      {rings.map((r) => (
        <g key={r}>
          <circle cx={w / 2} cy={h / 2} r={r * scale} fill="none" stroke="var(--map-ring)" />
          {!compact && (
            <text x={w / 2 + 4} y={h / 2 - r * scale - 4} className="map__ring-label">
              {Math.round(r)} m
            </text>
          )}
        </g>
      ))}
      <circle cx={w / 2} cy={h / 2} r={AIRCRAFT.geofenceM * scale} fill="none" stroke="var(--caution-strong)" strokeWidth={compact ? 1 : 1.5} strokeDasharray={compact ? '3 2' : '8 6'} />
      {track.map(
        (run, i) =>
          run.length > 1 && (
            <polyline
              key={i}
              points={run.map((p) => `${px(p)},${py(p)}`).join(' ')}
              fill="none"
              stroke="var(--accent)"
              strokeWidth={compact ? 2 : 3}
              strokeLinejoin="round"
            />
          ),
      )}
      <g transform={`translate(${w / 2} ${h / 2}) scale(${icon})`}>
        <rect x="-22" y="-22" width="44" height="44" rx="22" fill="var(--ink)" />
        <text y="9" textAnchor="middle" className="map__home">
          H
        </text>
      </g>
      {place && (
        <g className={stale ? 'is-stale' : ''} transform={`translate(${px(place)} ${py(place)}) rotate(${heading ?? 0}) scale(${icon})`}>
          <path d="M0 -30 L20 22 L0 10 L-20 22 Z" fill="var(--accent)" stroke="#fff" strokeWidth="4" />
        </g>
      )}
      {!compact && (
        <text x="18" y={h - 18} className="map__caption">
          {caption}
        </text>
      )}
    </svg>
  )
}
