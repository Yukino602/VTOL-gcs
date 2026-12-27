import { useId } from 'react'
import { clamp } from '../format'
import { useGlide } from '../useGlide'

/** Everything a round gauge needs to know about its scale */
export interface Gauge {
  at: number | null
  min: number
  max: number
  /** Gap between numbered ticks */
  step: number
  /** Below this is a problem, drawn red */
  low?: number
  /** The range we want to be in */
  good?: [number, number]
  /** One target value */
  mark?: number
}

const C = 80
const SWEEP = 135 // the scale runs this far either side of straight up
const polar = (deg: number, r: number, cx = C, cy = C) => {
  const a = (deg * Math.PI) / 180
  return [cx + r * Math.sin(a), cy - r * Math.cos(a)] as const
}
const arc = (from: number, to: number, r: number, cx = C, cy = C) => {
  const [x0, y0] = polar(from, r, cx, cy)
  const [x1, y1] = polar(to, r, cx, cy)
  return `M${x0} ${y0} A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x1} ${y1}`
}
const range = (min: number, max: number, step: number) =>
  Array.from({ length: Math.floor((max - min) / step + 0.001) + 1 }, (_, i) => min + i * step)

/** Round cockpit gauge: needle for a quick look, number for the exact value. */
export function Dial({ gauge, value, unit, label }: { gauge: Gauge; value: string; unit?: string; label: string }) {
  const { at, min, max, step, low, good, mark } = gauge
  const needle = useGlide(at)
  const angle = (v: number) => ((clamp(v, min, max) - min) / (max - min)) * SWEEP * 2 - SWEEP
  const isLow = low !== undefined && at !== null && at < low

  return (
    <svg className="dial" viewBox="0 0 160 160" role="img" aria-label={`${label}: ${value === '–' ? 'no data' : `${value} ${unit ?? ''}`}`}>
      <circle cx={C} cy={C} r="78" className="dial__face" />
      {low !== undefined && <path d={arc(angle(min), angle(low), 70)} className="dial__low" />}
      {good && <path d={arc(angle(good[0]), angle(good[1]), 70)} className="dial__good" />}
      {range(min, max, step / 2).map((n, i) => {
        const [x0, y0] = polar(angle(n), 73)
        const [x1, y1] = polar(angle(n), i % 2 ? 68 : 63)
        const [tx, ty] = polar(angle(n), 51)
        return (
          <g key={n}>
            <path d={`M${x0} ${y0}L${x1} ${y1}`} className="dial__tick" />
            {i % 2 === 0 && <text x={tx} y={ty + 4} className="dial__number">{n}</text>}
          </g>
        )
      })}
      {mark !== undefined && <path d="M80 18l-6 -11h12z" transform={`rotate(${angle(mark)} ${C} ${C})`} className="dial__mark" />}
      {needle !== null && (
        <path d="M77.5 80L79 20h2L82.5 80z" transform={`rotate(${angle(needle)} ${C} ${C})`} className="dial__needle" />
      )}
      <circle cx={C} cy={C} r="7" className="dial__hub" />
      <text x={C} y="129" className={`dial__value ${isLow ? 'dial__value--low' : ''} ${value.length > 3 ? 'dial__value--long' : ''}`}>{value}</text>
      {unit && <text x={C} y="144" className="dial__unit">{unit}</text>}
    </svg>
  )
}

const HX = 54
const HY = 100

/** Rotor tilt seen from the side: the pointer leans exactly as far as the front rotors do. */
export function TiltDial({ tilt, value }: { tilt: number | null; value: string }) {
  const t = useGlide(tilt)
  const at = (deg: number, r: number) => polar(deg, r, HX, HY)
  return (
    <svg className="dial" viewBox="0 0 160 160" role="img" aria-label={`Front rotors tilted ${value} degrees from vertical`}>
      <circle cx={C} cy={C} r="78" className="dial__face" />
      <path d={arc(15, 75, 66, HX, HY)} className="dial__good" />
      {range(0, 90, 15).map((n, i) => {
        const [x0, y0] = at(n, 69)
        const [x1, y1] = at(n, i % 2 ? 64 : 59)
        const [tx, ty] = at(n, 80)
        return (
          <g key={n}>
            <path d={`M${x0} ${y0}L${x1} ${y1}`} className="dial__tick" />
            {i % 2 === 0 && <text x={tx} y={ty + 4} className="dial__number">{n}</text>}
          </g>
        )
      })}
      {t !== null && (
        <g transform={`rotate(${t} ${HX} ${HY})`} className="dial__needle">
          <path d={`M${HX - 2} ${HY}v-38h4v38z`} />
          <rect x={HX - 5} y={HY - 50} width="10" height="16" rx="2" />
          <path d={`M${HX - 24} ${HY - 53}q24 -5 48 0q-24 3 -48 0z`} />
        </g>
      )}
      <circle cx={HX} cy={HY} r="7" className="dial__hub" />
      <text x={C} y="136" className="dial__value">{value}°</text>
    </svg>
  )
}

/** Small artificial horizon. */
export function AttitudeDial({ roll, pitch }: { roll: number | null; pitch: number | null }) {
  const clip = useId()
  const r = useGlide(roll, 360)
  const p = useGlide(pitch)
  return (
    <svg className="dial" viewBox="0 0 160 160" role="img" aria-label="Attitude">
      <circle cx={C} cy={C} r="78" className="dial__face" />
      <clipPath id={clip}>
        <circle cx={C} cy={C} r="62" />
      </clipPath>
      {r !== null && p !== null && (
        <g clipPath={`url(#${clip})`}>
          <g transform={`rotate(${-r} ${C} ${C}) translate(0 ${clamp(p, -30, 30) * 1.8})`}>
            <rect x="-80" y="-120" width="320" height="200" className="dial__sky" />
            <rect x="-80" y="80" width="320" height="200" className="dial__ground" />
            <path d="M-80 80h320M64 62h32M54 44h52M64 98h32M54 116h52" className="dial__pitch" />
          </g>
        </g>
      )}
      {[-60, -30, 0, 30, 60].map((n) => {
        const [x0, y0] = polar(n, 74)
        const [x1, y1] = polar(n, 65)
        return <path key={n} d={`M${x0} ${y0}L${x1} ${y1}`} className="dial__tick" />
      })}
      <path d="M40 80h24l6 8M120 80H96l-6 8M80 78v4" className="dial__plane" />
    </svg>
  )
}
