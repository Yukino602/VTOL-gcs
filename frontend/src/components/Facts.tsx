export interface Fact {
  label: string
  value: string
  unit?: string
  old?: boolean
}

/** Short list of names and values, one per line. */
export function Facts({ items }: { items: Fact[] }) {
  return (
    <dl className="facts">
      {items.map(({ label, value, unit, old }) => (
        <div key={label} className={old ? 'is-stale' : ''}>
          <dt>{label}</dt>
          <dd>
            {value}
            {unit && value !== '–' && <span>{unit}</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}
