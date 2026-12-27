import { clamp } from '../format'
import { useGlide } from '../useGlide'

interface HorizonProps {
  roll: number | null
  pitch: number | null
  ground: string
  stale: boolean
}

/** Artificial horizon driven by attitude. Draws nothing when the attitude is unknown. */
export function Horizon({ roll, pitch, ground, stale }: HorizonProps) {
  const r = useGlide(roll, 360)
  const p = useGlide(pitch)
  if (r === null || p === null) return null
  return (
    <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" className={`hero__layer ${stale ? 'is-stale' : ''}`} aria-hidden="true">
      <g transform={`rotate(${-r} 800 450) translate(0 ${clamp(p, -30, 30) * 12})`}>
        <rect x="-1000" y="450" width="3600" height="2000" fill={ground} />
        <path d="M-1000 450h3600" stroke="#fff" strokeWidth="2" opacity="0.6" />
        {[-20, -10, 10, 20].map((mark) => (
          <g key={mark} opacity="0.75">
            <path d={`M${mark % 20 === 0 ? 700 : 740} ${450 - mark * 12}h${mark % 20 === 0 ? 200 : 120}`} stroke="#fff" strokeWidth="2.5" />
            <text x="915" y={455 - mark * 12} className="hero__pitch-label">{Math.abs(mark)}</text>
          </g>
        ))}
      </g>
      <path d="M752 450h30l10 12 8-12 8 12 10-12h30" stroke="#FFD24A" strokeWidth="4" fill="none" />
    </svg>
  )
}
