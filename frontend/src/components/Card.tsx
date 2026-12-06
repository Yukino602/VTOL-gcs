import type { ReactNode } from 'react'

interface CardProps {
  title: string
  /** Greys the card out when its data hasn't arrived recently */
  stale?: boolean
  children: ReactNode
}

export function Card({ title, stale = false, children }: CardProps) {
  return (
    <section className={`card${stale ? ' card--stale' : ''}`}>
      <header className="card__title">
        {title}
        {stale && <span className="card__stale-tag">No recent data</span>}
      </header>
      {children}
    </section>
  )
}

export function Stat({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="stat">
      <div className="stat__label">{label}</div>
      <div className="stat__value">
        {value}
        {unit && <span className="stat__unit">{unit}</span>}
      </div>
    </div>
  )
}
