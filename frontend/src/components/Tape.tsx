import { useGlide } from '../useGlide'

interface TapeProps {
  side: 'left' | 'right'
  title: string
  unit: string
  value: number | null
  /** pixels per unit and the gap between labelled ticks */
  pxPerUnit: number
  step: number
  bug?: number // magenta target marker
  limit?: number // red limit line
  stale: boolean
}

const H = 240
const MID = 122
const BOX_H = 32

/** Moving speed / height tape like an aircraft display. The readout box stays in the middle. */
export function Tape({ side, title, unit, value, pxPerUnit, step, bug, limit, stale }: TapeProps) {
  const v = useGlide(value) ?? 0 // the scale glides, the number in the box stays exact
  const left = side === 'left'
  const tickX = left ? 62 : 8
  const labelX = left ? 56 : 28
  const boxX = left ? 6 : 14

  const ticks: { y: number; n: number }[] = []
  const first = Math.floor((v - 110 / pxPerUnit) / step) * step
  for (let n = first; n <= v + 110 / pxPerUnit; n += step) {
    const y = MID - (n - v) * pxPerUnit
    if (y < 30 || y > H - 30 || n < 0) continue // keep clear of the caption and unit text
    ticks.push({ y, n })
  }

  const yOf = (n: number) => MID - (n - v) * pxPerUnit
  const bugY = bug !== undefined ? yOf(bug) : null
  const limitY = limit !== undefined ? yOf(limit) : null
  const over = limit !== undefined && value !== null && value > limit

  return (
    <svg
      className={`tape tape--${side} ${stale ? 'is-stale' : ''}`}
      viewBox={`0 0 84 ${H}`}
      role="img"
      aria-label={`${title}: ${value === null ? 'no data' : `${value.toFixed(1)} ${unit}`}`}
    >
      <rect x="0" y="0" width="84" height={H} rx="10" fill="rgba(12,20,28,0.55)" />
      <text x="42" y="16" textAnchor="middle" className="tape__caption">
        {title}
      </text>
      {ticks.map(({ y, n }) => (
        <g key={n}>
          <path d={`M${tickX} ${y}h14`} stroke="#fff" strokeWidth="2" />
          {Math.abs(y - MID) > BOX_H / 2 + 6 && (
            <text x={labelX} y={y + 5} textAnchor={left ? 'end' : 'start'} className="tape__label">
              {n}
            </text>
          )}
        </g>
      ))}
      {limitY !== null && limitY > 22 && limitY < H - 18 && (
        <path d={`M2 ${limitY}h80`} stroke="#FF5A4E" strokeWidth="3" />
      )}
      {bugY !== null && bugY > 22 && bugY < H - 18 && (
        <path
          d={left ? `M84 ${bugY} l-10 -7 v14 z` : `M0 ${bugY} l10 -7 v14 z`}
          fill="var(--accent)"
        />
      )}
      <rect x={boxX} y={MID - BOX_H / 2} width="64" height={BOX_H} rx="6" fill={over ? '#FF5A4E' : '#fff'} />
      <text x={boxX + 32} y={MID + 7} textAnchor="middle" className="tape__value">
        {value === null ? '–' : value.toFixed(1)}
      </text>
      <text x="42" y={H - 8} textAnchor="middle" className="tape__caption">
        {unit}
      </text>
    </svg>
  )
}
