import type { Telemetry } from '../../types'
import { partHealth, type Choice, type PartInfo } from './parts'

interface PartCardProps {
  part: PartInfo
  data: Telemetry | null
  isStale: (m: string) => boolean
  onClose: () => void
}

const CHOICE: Record<Choice, string> = { bought: 'Bought', report: 'Picked in our report', open: 'Not chosen yet' }

/** Live readings for the part picked on the 3D model. */
export function PartCard({ part, data, isStale, onClose }: PartCardProps) {
  const { health, text, live } = partHealth(part, data, isStale)
  const readings = data && part.message && data.ages[part.message] !== undefined ? part.read(data) : []
  const age = data && part.message ? data.ages[part.message] : undefined

  return (
    <aside className="part-card" aria-label={part.name}>
      <div className="part-card__head">
        <h2 className="part-card__name">{part.name}</h2>
        <button type="button" className="part-card__close" onClick={onClose} aria-label="Close part details">
          <svg width="14" height="14" viewBox="0 0 14 14" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M2 2l10 10M12 2L2 12" />
          </svg>
        </button>
      </div>
      <span className={`part-card__health part-card__health--${health}`}>{text}</span>
      <p className="part-card__purpose">{part.purpose}</p>
      {readings.length > 0 && (
        <dl className={`part-card__readings ${live ? '' : 'is-stale'}`}>
          {readings.map((r) => (
            <div key={r.label} className={live && r.from && isStale(r.from) ? 'is-stale' : ''}>
              <dt>{r.label}</dt>
              <dd>
                {r.value}
                {r.unit && r.value !== '–' && <span>{r.unit}</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <div className="part-card__product">
        <strong>{part.product}</strong>
        <span className={`tag tag--${part.choice}`}>{CHOICE[part.choice]}</span>
        {part.specs?.map((s) => (
          <span key={s.label} className="part-card__spec">
            {s.label}: {s.value} {s.unit}
          </span>
        ))}
      </div>
      {!live && age !== undefined && <span className="muted small">Last update {Math.round(age)} s ago</span>}
    </aside>
  )
}
