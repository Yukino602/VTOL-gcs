interface StatProps {
  label: string
  value: string
  unit?: string
  size?: 'md' | 'lg'
  tone?: 'normal' | 'muted' | 'caution' | 'warning'
}

/** Label above a number. Long values shrink and never spill into the next column. */
export function Stat({ label, value, unit, size = 'md', tone = 'normal' }: StatProps) {
  return (
    <div className="stat">
      <span className="stat__label">{label}</span>
      <span className={`stat__value stat__value--${size} tone-${tone}`} title={unit ? `${value} ${unit}` : value}>
        {value}
        {unit && <span className="stat__unit">{unit}</span>}
      </span>
    </div>
  )
}
