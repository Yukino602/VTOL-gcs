import type { ReactNode } from 'react'
import { AIRCRAFT, PACK_WH } from '../aircraft'
import { fmt, outputPct, radioSignal } from '../format'
import type { Telemetry } from '../types'
import { Dial, TiltDial } from './Dial'
import { Facts, type Fact } from './Facts'

type PanelProps = { data: Telemetry | null; isStale: (m: string) => boolean }

// --- Needs attention -------------------------------------------------------

interface Alert {
  level: 'caution' | 'warning'
  text: string
}

const WATCHED: [string, string][] = [
  ['HEARTBEAT', 'Mode and armed state'],
  ['ATTITUDE', 'Attitude'],
  ['VFR_HUD', 'Speed'],
  ['GLOBAL_POSITION_INT', 'Position and height'],
  ['SYS_STATUS', 'Battery'],
  ['SERVO_OUTPUT_RAW', 'Motor outputs'],
]

const TILT_MISMATCH_DEG = 10
const SHOWN = 5

function findAlerts(data: Telemetry | null, online: boolean, isStale: (m: string) => boolean): Alert[] {
  if (!online) return [{ level: 'warning', text: 'Ground station backend is offline' }, ...(data ? recentMessages(data) : [])]
  if (!data) return []
  if (!data.link.connected) {
    const age = data.link.silent_for
    return [{ level: 'warning', text: age === null ? 'No telemetry received yet' : `No telemetry for ${age.toFixed(0)} s` }, ...recentMessages(data)]
  }

  const alerts: Alert[] = []
  for (const [msg, label] of WATCHED) {
    if (isStale(msg)) {
      const age = data.ages[msg]
      alerts.push({ level: 'caution', text: `${label} stopped updating${age !== undefined ? ` ${age.toFixed(0)} s ago` : ''}` })
    }
  }

  const rem = data.battery.remaining
  if (rem !== null && rem < AIRCRAFT.reservePct) alerts.push({ level: 'warning', text: `Battery below landing reserve (${rem}%)` })
  else if (rem !== null && rem < AIRCRAFT.reservePct + 10) alerts.push({ level: 'caution', text: `Battery getting low (${rem}%)` })

  const alt = data.position.relative_alt
  if (alt !== null && alt > AIRCRAFT.heightLimit) alerts.push({ level: 'warning', text: `Above the ${AIRCRAFT.heightLimit} m height limit` })
  else if (alt !== null && alt > AIRCRAFT.heightLimit * 0.9) alerts.push({ level: 'caution', text: `Close to the ${AIRCRAFT.heightLimit} m height limit` })

  const rssi = radioSignal(data)
  if (rssi !== null && rssi < AIRCRAFT.weakRssi) alerts.push({ level: 'caution', text: 'Weak telemetry signal' })

  if (!isStale('ATTITUDE') && (data.attitude.roll === null || data.attitude.pitch === null)) {
    alerts.push({ level: 'warning', text: 'The aircraft sends no usable attitude' })
  }

  const [left, right] = data.servos.tilt_deg
  if (left != null && right != null && Math.abs(left - right) > TILT_MISMATCH_DEG) {
    alerts.push({ level: 'warning', text: `Front rotors tilted differently (${fmt(left, 0)}° and ${fmt(right, 0)}°)` })
  }

  if (data.armed && data.home && !data.home.from_takeoff) {
    alerts.push({ level: 'caution', text: 'Take-off point not known. Distance is from where we first saw the aircraft' })
  }

  return [...alerts, ...recentMessages(data)]
}

/** Most serious first, each text once. */
function sortAlerts(alerts: Alert[]): Alert[] {
  const sorted = [...alerts.filter((a) => a.level === 'warning'), ...alerts.filter((a) => a.level === 'caution')]
  return sorted.filter((a, i) => sorted.findIndex((b) => b.text === a.text) === i)
}

function recentMessages(data: Telemetry): Alert[] {
  return data.messages.flatMap((m) => (m.level !== 'info' && data.time - m.time <= 20 ? [{ level: m.level, text: m.text }] : []))
}

export function AttentionPanel({ data, isStale, online }: PanelProps & { online: boolean }) {
  const alerts = sortAlerts(findAlerts(data, online, isStale))
  if (alerts.length === 0) {
    return (
      <section className="attention attention--clear" aria-label="Needs attention">
        <span className="attention__title">Nothing needs attention</span>
      </section>
    )
  }
  const warnings = alerts.filter((a) => a.level === 'warning').length
  const worst = warnings ? 'warning' : 'caution'
  const shown = alerts.slice(0, Math.max(SHOWN, warnings)) // never hide a warning
  return (
    <section className={`attention attention--${worst}`} aria-label="Needs attention" aria-live="polite">
      <div className="attention__head">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
          <path d="M12 3l10 18H2z" />
          <path d="M12 10v5M12 18v.5" />
        </svg>
        <span className="attention__title">Needs attention</span>
      </div>
      <ul className="attention__list">
        {shown.map((a) => (
          <li key={a.text} className={`attention__item attention__item--${a.level}`}>
            {a.text}
          </li>
        ))}
        {alerts.length > shown.length && <li className="small">and {alerts.length - shown.length} more</li>}
      </ul>
    </section>
  )
}

// --- Instruments -----------------------------------------------------------

/** A round gauge set into the panel, with its details beside it. */
function Instrument({ title, status, tone, stale, dial, facts }: InstrumentProps) {
  return (
    <section className={`instrument ${stale ? 'is-stale' : ''}`} aria-label={title}>
      {dial}
      <div className="instrument__text">
        <h2 className="instrument__title">{title}</h2>
        <p className={`instrument__status ${tone ? `tone-${tone}` : ''}`}>{status}</p>
        <Facts items={facts} />
      </div>
    </section>
  )
}

interface InstrumentProps {
  title: string
  status: string
  tone?: 'warning'
  stale: boolean
  dial: ReactNode
  facts: Fact[]
}

export function TiltPanel({ data, isStale }: PanelProps) {
  const [left, right] = data?.servos.tilt_deg ?? []
  const tilt = left != null && right != null ? (left + right) / 2 : (left ?? right ?? null)
  const mode = data?.mode ?? ''
  const rearPct = outputPct(data?.servos.motors[2])

  let status = mode || '–'
  if (mode.startsWith('Transition') && tilt !== null) {
    const done = mode === 'Transition to hover' ? 1 - tilt / 90 : tilt / 90
    status = `${Math.round(done * 100)}% through transition`
  }

  return (
    <Instrument
      title="Rotor tilt"
      status={status}
      stale={isStale('SERVO_OUTPUT_RAW')}
      dial={<TiltDial tilt={tilt} value={fmt(tilt, 0)} />}
      facts={[
        { label: 'Airspeed', value: fmt(data?.hud.airspeed), unit: 'm/s', old: isStale('VFR_HUD') },
        { label: 'Cruise', value: fmt(AIRCRAFT.cruiseSpeed, 0), unit: 'm/s' },
        { label: 'Rear motor', value: fmt(rearPct, 0), unit: '%' },
      ]}
    />
  )
}

export function BatteryPanel({ data, isStale }: PanelProps) {
  const b = data?.battery
  const rem = b?.remaining ?? null
  const current = b?.current ?? null
  const low = rem !== null && rem < AIRCRAFT.reservePct

  let status = 'No reading'
  if (rem !== null && current !== null && current > 1) {
    const ahLeft = ((rem - AIRCRAFT.reservePct) / 100) * AIRCRAFT.batteryCapacityAh
    status = ahLeft <= 0 ? 'At landing reserve' : `${Math.round((ahLeft / current) * 60)} min to landing reserve`
  } else if (rem !== null) {
    status = current === null ? 'No current reading' : 'Not drawing power'
  }

  return (
    <Instrument
      title="Battery"
      status={status}
      tone={low ? 'warning' : undefined}
      stale={isStale('SYS_STATUS')}
      dial={<Dial label="Battery" value={fmt(rem, 0)} unit="%" gauge={{ at: rem, min: 0, max: 100, step: 20, low: AIRCRAFT.reservePct }} />}
      facts={[
        { label: 'Voltage', value: fmt(b?.voltage), unit: 'V' },
        { label: 'Current', value: fmt(current), unit: 'A' },
        { label: 'Used', value: fmt(rem === null ? null : ((100 - rem) / 100) * PACK_WH, 0), unit: 'Wh' },
      ]}
    />
  )
}

export function EndurancePanel({ data, isStale }: PanelProps) {
  const stale = isStale('SYS_STATUS') || isStale('VFR_HUD')
  const { voltage: v, current: a, remaining: rem } = data?.battery ?? { voltage: null, current: null, remaining: null }
  const gs = data?.hud.groundspeed ?? null
  const power = v !== null && a !== null ? v * a : null

  const whPerKm = power !== null && gs !== null && gs > 3 ? power / (gs * 3.6) : null
  const flying = !!data?.armed && power !== null && power > 100
  const minutes = flying && rem !== null ? (((rem / 100) * PACK_WH) / power) * 60 : null
  const [lo, hi] = AIRCRAFT.enduranceTargetMin

  return (
    <Instrument
      title="Endurance"
      status={stale ? 'Not updating' : 'At this power use'}
      stale={stale}
      dial={<Dial label="Endurance" value={fmt(minutes, 0)} unit="min" gauge={{ at: minutes, min: 0, max: hi, step: 20, good: [lo, hi] }} />}
      facts={[
        { label: 'Target', value: `${lo}–${hi}`, unit: 'min' },
        { label: 'Per km', value: fmt(whPerKm), unit: 'Wh' },
      ]}
    />
  )
}
