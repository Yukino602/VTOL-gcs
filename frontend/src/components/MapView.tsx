import { AIRCRAFT } from '../aircraft'
import type { Sample } from '../useHistory'

interface MapViewProps {
  samples: Sample[]
  north: number | null
  east: number | null
  heading: number | null
  compact?: boolean
}

const W = 1600
const H = 900

/**
 * Offline map: home in the middle, geofence ring, flown track and the aircraft.
 * No map tiles yet, so it works at a field with no internet.
 */
export function MapView({ samples, north, east, heading, compact = false }: MapViewProps) {
  const track = samples.filter((s) => s.north !== null && s.east !== null) as (Sample & { north: number; east: number })[]
  const farthest = Math.max(AIRCRAFT.geofenceM, ...track.map((s) => Math.hypot(s.north, s.east)), Math.hypot(north ?? 0, east ?? 0))
  const scale = (H / 2 - 40) / (farthest * 1.08) // px per metre
  const px = (e: number) => W / 2 + e * scale
  const py = (n: number) => H / 2 - n * scale

  const ringStep = farthest > 1500 ? 500 : farthest > 600 ? 200 : 100
  const rings: number[] = []
  for (let r = ringStep; r < farthest * 1.1; r += ringStep) rings.push(r)

  const distance = north !== null && east !== null ? Math.hypot(north, east) : null

  return (
    <svg
      className="mapview"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid slice"
      role="img"
      aria-label={`Map: ${distance === null ? 'no position' : `${Math.round(distance)} metres from home`}`}
    >
      <rect width={W} height={H} fill="var(--map-bg)" />
      {rings.map((r) => (
        <g key={r}>
          <circle cx={W / 2} cy={H / 2} r={r * scale} fill="none" stroke="var(--map-ring)" strokeWidth="2" />
          {!compact && (
            <text x={W / 2 + 8} y={H / 2 - r * scale - 8} className="map__ring-label">
              {r} m
            </text>
          )}
        </g>
      ))}
      <circle
        cx={W / 2}
        cy={H / 2}
        r={AIRCRAFT.geofenceM * scale}
        fill="none"
        stroke="var(--caution-strong)"
        strokeWidth={compact ? 6 : 3}
        strokeDasharray="14 10"
      />
      {track.length > 1 && (
        <polyline
          points={track.map((s) => `${px(s.east)},${py(s.north)}`).join(' ')}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={compact ? 12 : 6}
          strokeLinejoin="round"
        />
      )}
      <rect x={W / 2 - 22} y={H / 2 - 22} width="44" height="44" rx="10" fill="var(--ink)" />
      <text x={W / 2} y={H / 2 + 9} textAnchor="middle" className="map__home">
        H
      </text>
      {north !== null && east !== null && (
        <g transform={`translate(${px(east)} ${py(north)}) rotate(${heading ?? 0})`}>
          <path d="M0 -30 L20 22 L0 10 L-20 22 Z" fill="var(--accent)" stroke="#fff" strokeWidth="4" />
        </g>
      )}
      {!compact && (
        <text x="40" y={H - 36} className="map__caption">
          {distance === null
            ? 'Waiting for GPS position'
            : `${Math.round(distance)} m from home · geofence ${AIRCRAFT.geofenceM} m`}
        </text>
      )}
    </svg>
  )
}
