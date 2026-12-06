import type { Telemetry } from '../types'
import { fmt } from '../format'
import { Card, Stat } from './Card'

type CardData = { data: Telemetry | null; isStale: (messageType: string) => boolean }

export function FlightCard({ data, isStale }: CardData) {
  const hud = data?.hud
  const att = data?.attitude
  return (
    <Card title="Flight" stale={isStale('VFR_HUD')}>
      <div className="stats">
        <Stat label="Height" value={fmt(hud?.alt)} unit="m" />
        <Stat label="Airspeed" value={fmt(hud?.airspeed)} unit="m/s" />
        <Stat label="Climb" value={fmt(hud?.climb)} unit="m/s" />
        <Stat label="Heading" value={fmt(hud?.heading, 0)} unit="°" />
        <Stat label="Roll" value={fmt(att?.roll)} unit="°" />
        <Stat label="Pitch" value={fmt(att?.pitch)} unit="°" />
      </div>
    </Card>
  )
}

export function TiltCard({ data, isStale }: CardData) {
  const tilt = data?.servos.tilt_deg ?? null
  const [fl, fr, rear] = data?.servos.motors ?? []
  const pct = (pwm: number | null | undefined) =>
    pwm ? `${Math.round(((pwm - 1000) / 1000) * 100)}` : '–'
  return (
    <Card title="Rotors" stale={isStale('SERVO_OUTPUT_RAW')}>
      <div className="stats">
        <Stat label="Tilt" value={fmt(tilt, 0)} unit="°" />
        <Stat label="Throttle" value={fmt(data?.hud.throttle, 0)} unit="%" />
        <Stat label="Front left" value={pct(fl)} unit="%" />
        <Stat label="Front right" value={pct(fr)} unit="%" />
        <Stat label="Rear" value={pct(rear)} unit="%" />
      </div>
      <div className="bar" aria-label="Tilt from hover (0°) to forward (90°)">
        <div className="bar__fill" style={{ width: `${((tilt ?? 0) / 90) * 100}%` }} />
      </div>
      <div className="bar__labels">
        <span>Hover 0°</span>
        <span>Forward 90°</span>
      </div>
    </Card>
  )
}

export function BatteryCard({ data, isStale }: CardData) {
  const b = data?.battery
  const remaining = b?.remaining ?? null
  const low = remaining !== null && remaining < 25
  return (
    <Card title="Battery" stale={isStale('SYS_STATUS')}>
      <div className="stats">
        <Stat label="Remaining" value={fmt(remaining, 0)} unit="%" />
        <Stat label="Voltage" value={fmt(b?.voltage)} unit="V" />
        <Stat label="Current" value={fmt(b?.current)} unit="A" />
      </div>
      <div className={`bar ${low ? 'bar--warning' : ''}`}>
        <div className="bar__fill" style={{ width: `${remaining ?? 0}%` }} />
        <div className="bar__reserve" style={{ left: '25%' }} title="Landing reserve (25%)" />
      </div>
    </Card>
  )
}

export function PositionCard({ data, isStale }: CardData) {
  const p = data?.position
  return (
    <Card title="Position" stale={isStale('GLOBAL_POSITION_INT')}>
      <div className="stats">
        <Stat label="Latitude" value={fmt(p?.lat, 6)} />
        <Stat label="Longitude" value={fmt(p?.lon, 6)} />
        <Stat label="Height above home" value={fmt(p?.relative_alt)} unit="m" />
      </div>
      <p className="hint">Map view comes next. See the UI mockups.</p>
    </Card>
  )
}

export function PayloadCard({ data, isStale }: CardData) {
  const entries = Object.entries(data?.payload ?? {})
  return (
    <Card title="Payload sensors" stale={isStale('NAMED_VALUE_FLOAT')}>
      {entries.length === 0 ? (
        <p className="hint">No payload values received.</p>
      ) : (
        <div className="stats">
          {entries.map(([name, value]) => (
            <Stat key={name} label={name} value={fmt(value, 2)} />
          ))}
        </div>
      )}
    </Card>
  )
}

export function LinkCard({ data, isStale }: CardData) {
  const r = data?.radio
  return (
    <Card title="Telemetry link" stale={isStale('RADIO_STATUS')}>
      <div className="stats">
        <Stat label="RSSI (ground)" value={fmt(r?.rssi, 0)} />
        <Stat label="RSSI (air)" value={fmt(r?.remrssi, 0)} />
        <Stat label="Last heartbeat" value={fmt(data?.link.heartbeat_age)} unit="s ago" />
      </div>
      <p className="hint">
        Source: <code>{data?.link.connection ?? '–'}</code>
        {data?.link.recording && (
          <>
            {' '}· Recording <code>{data.link.recording}</code>
          </>
        )}
      </p>
    </Card>
  )
}

export function MessagesCard({ data }: { data: Telemetry | null }) {
  const messages = data?.messages ?? []
  return (
    <Card title="Messages">
      <ul className="messages">
        {messages.length === 0 && <li className="hint">Nothing yet.</li>}
        {messages.map((m, i) => (
          <li key={`${m.time}-${i}`} className={`messages__item messages__item--${m.level}`}>
            <time>{new Date(m.time * 1000).toLocaleTimeString()}</time>
            <span>{m.text}</span>
          </li>
        ))}
      </ul>
    </Card>
  )
}
