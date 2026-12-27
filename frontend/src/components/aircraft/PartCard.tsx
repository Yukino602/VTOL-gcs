import type { Telemetry } from '../../types'
import { AttitudeDial, Dial } from '../Dial'
import { Facts } from '../Facts'
import { partHealth, type Choice, type PartInfo } from './parts'

interface PartCardProps {
  part: PartInfo
  data: Telemetry | null
  isStale: (m: string) => boolean
  onClose: () => void
}

const CHOICE: Record<Choice, string> = { bought: 'Bought', report: 'Picked in our report', open: 'Not chosen yet' }

/** Callout for the part picked on the 3D model. The line from the part runs on under its name. */
export function PartCard({ part, data, isStale, onClose }: PartCardProps) {
  const { health, text, live } = partHealth(part, data, isStale)
  const readings = data && part.message && data.ages[part.message] !== undefined ? part.read(data) : []
  const age = data && part.message ? data.ages[part.message] : undefined
  const main = readings.find((r) => r.gauge)
  const specs = part.specs?.map((s) => `${s.label} ${s.value}${s.unit ? ` ${s.unit}` : ''}`)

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
      {readings.length > 0 && data && (
        <div className={`part-card__live ${live ? '' : 'is-stale'}`}>
          {main?.gauge && <Dial key={part.id} gauge={main.gauge} value={main.value} unit={main.unit} label={main.label} />}
          {part.horizon && <AttitudeDial roll={data.attitude.roll} pitch={data.attitude.pitch} />}
          <Facts items={readings.filter((r) => r !== main).map((r) => ({ ...r, old: live && !!r.from && isStale(r.from) }))} />
        </div>
      )}
      {!live && age !== undefined && <span className="muted small">Last update {Math.round(age)} s ago</span>}
      <div className="part-card__product">
        <strong>{part.product}</strong>
        <span>{CHOICE[part.choice]}</span>
        {specs?.map((s) => <span key={s}>{s}</span>)}
      </div>
    </aside>
  )
}
