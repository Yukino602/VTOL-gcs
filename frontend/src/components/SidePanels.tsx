import { AIRCRAFT, PACK_WH } from '../aircraft'
import { fmt, outputPct, radioSignal } from '../format'
import type { Telemetry } from '../types'
import { Stat } from './Stat'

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
      <section className="panel attention attention--clear" aria-label="Needs attention">
        <span className="attention__title">Nothing needs attention</span>
      </section>
    )
  }
  const warnings = alerts.filter((a) => a.level === 'warning').length
  const worst = warnings ? 'warning' : 'caution'
  const shown = alerts.slice(0, Math.max(SHOWN, warnings)) // never hide a warning
  return (
    <section className={`panel attention attention--${worst}`} aria-label="Needs attention" aria-live="polite">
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
        {alerts.length > shown.length && <li className="muted small">and {alerts.length - shown.length} more</li>}
      </ul>
    </section>
  )
}

// --- Rotor tilt dial -------------------------------------------------------

const CX = 90
const CY = 100
const R = 70
const pt = (deg: number, r = R) => {
  const a = (deg * Math.PI) / 180
  return [CX + r * Math.sin(a), CY - r * Math.cos(a)] as const
}
const arc = (from: number, to: number) => {
  const [x0, y0] = pt(from)
  const [x1, y1] = pt(to)
  return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${R} ${R} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`
}

export function TiltPanel({ data, isStale }: PanelProps) {
  const [left, right] = data?.servos.tilt_deg ?? []
  const tilt = left != null && right != null ? (left + right) / 2 : (left ?? right ?? null)
  const t = tilt ?? 0
  const mode = data?.mode ?? ''
  const inTransition = mode.startsWith('Transition')
  const backToHover = mode === 'Transition to hover'
  const rearPct = outputPct(data?.servos.motors[2])
  const [nx, ny] = pt(t, R - 4)

  let status = mode || '–'
  if (inTransition && tilt !== null) status = `${Math.round((backToHover ? 1 - t / 90 : t / 90) * 100)}% through transition`

  return (
    <section className={`panel ${isStale('SERVO_OUTPUT_RAW') ? 'is-stale' : ''}`} aria-label="Rotor tilt">
      <div className="panel__head">
        <span className="panel__title">Rotor tilt</span>
        <span className="muted small truncate">{status}</span>
      </div>
      <div className="tilt">
        <svg viewBox="0 0 220 125" className="tilt__dial" role="img" aria-label={`Front rotors tilted ${fmt(tilt, 0)} degrees from vertical`}>
          <path d={arc(0, 90)} stroke="var(--line)" strokeWidth="10" fill="none" />
          <path d={arc(15, 75)} stroke="var(--accent-soft)" strokeWidth="10" fill="none" />
          {t > 0.5 && <path d={arc(0, t)} stroke="var(--accent)" strokeWidth="10" fill="none" />}
          <line x1={CX} y1={CY} x2={nx} y2={ny} stroke="var(--ink)" strokeWidth="3" strokeLinecap="round" />
          <g transform={`translate(${nx} ${ny}) rotate(${t})`}>
            <rect x="-6" y="-9" width="12" height="18" rx="3" fill="var(--ink)" />
            <line x1="-20" y1="-10" x2="20" y2="-10" stroke="var(--ink)" strokeWidth="3" strokeLinecap="round" />
          </g>
          <circle cx={CX} cy={CY} r="6" fill="var(--ink)" />
          <text x="8" y="34" className="tilt__label">Hover</text>
          <text x="174" y="104" className="tilt__label">Forward</text>
        </svg>
        <div className="tilt__readout">
          <span className="big-number">{fmt(tilt, 0)}°</span>
          <span className="muted small">from vertical</span>
        </div>
      </div>
      <div className="grid-2 divider-top">
        <Stat label="Airspeed / cruise" value={`${fmt(data?.hud.airspeed)} / ${AIRCRAFT.cruiseSpeed}`} unit="m/s" tone={isStale('VFR_HUD') ? 'muted' : 'normal'} />
        <Stat
          label="Rear motor"
          value={rearPct === null ? '–' : `${fmt(rearPct, 0)}%`}
          unit={!inTransition ? undefined : backToHover ? 'speeding up' : 'slowing'}
        />
      </div>
    </section>
  )
}

// --- Battery ---------------------------------------------------------------

export function BatteryPanel({ data, isStale }: PanelProps) {
  const b = data?.battery
  const rem = b?.remaining ?? null
  const current = b?.current ?? null
  const low = rem !== null && rem < AIRCRAFT.reservePct

  let untilReserve = '–'
  if (rem !== null && current !== null && current > 1) {
    const ahLeft = ((rem - AIRCRAFT.reservePct) / 100) * AIRCRAFT.batteryCapacityAh
    untilReserve = ahLeft <= 0 ? 'At landing reserve' : `${Math.round((ahLeft / current) * 60)} min until landing reserve`
  } else if (rem !== null) {
    untilReserve = current === null ? 'No current reading' : 'Not drawing power'
  }
  const usedWh = rem !== null ? ((100 - rem) / 100) * PACK_WH : null

  return (
    <section className={`panel ${isStale('SYS_STATUS') ? 'is-stale' : ''}`} aria-label="Battery">
      <div className="panel__head">
        <span className="panel__title">Battery</span>
        <span className="muted small">
          {AIRCRAFT.batteryCells}S, {AIRCRAFT.batteryCapacityAh * 1000} mAh
        </span>
      </div>
      <div className="battery__top">
        <span className={`big-number ${low ? 'tone-warning' : ''}`}>{fmt(rem, 0)}%</span>
        <span className={`battery__eta ${low ? 'tone-warning' : ''}`}>{untilReserve}</span>
      </div>
      <div className="meter">
        <div className={`meter__fill ${low ? 'meter__fill--warning' : ''}`} style={{ width: `${rem ?? 0}%` }} />
        <div className="meter__mark" style={{ left: `${AIRCRAFT.reservePct}%` }} />
      </div>
      <span className="muted small">Red line is the {AIRCRAFT.reservePct}% landing reserve</span>
      <div className="grid-3">
        <Stat label="Voltage" value={fmt(b?.voltage)} unit="V" />
        <Stat label="Current" value={fmt(current)} unit="A" />
        <Stat label="Used" value={fmt(usedWh, 0)} unit="Wh" />
      </div>
    </section>
  )
}

// --- Efficiency ------------------------------------------------------------

export function EfficiencyPanel({ data, isStale }: PanelProps) {
  const stale = isStale('SYS_STATUS') || isStale('VFR_HUD')
  const v = data?.battery.voltage ?? null
  const a = data?.battery.current ?? null
  const gs = data?.hud.groundspeed ?? null
  const rem = data?.battery.remaining ?? null
  const power = v !== null && a !== null ? v * a : null

  const whPerKm = power !== null && gs !== null && gs > 3 ? power / (gs * 3.6) : null
  const flying = !!data?.armed && power !== null && power > 100
  const enduranceMin = flying && power !== null && rem !== null ? (((rem / 100) * PACK_WH) / power) * 60 : null
  const [lo, hi] = AIRCRAFT.enduranceTargetMin
  const scaleMax = hi * 1.0
  const pct = enduranceMin === null ? 0 : Math.min(100, (enduranceMin / scaleMax) * 100)

  return (
    <section className={`panel ${stale ? 'is-stale' : ''}`} aria-label="Efficiency">
      <div className="panel__head">
        <span className="panel__title">Efficiency</span>
        <span className="muted small">{stale ? 'Not updating' : whPerKm === null ? 'Shown in forward flight' : 'Live estimate'}</span>
      </div>
      <div className="eff__top">
        <span className="big-number">{fmt(whPerKm)}</span>
        <span className="muted">Wh per km</span>
      </div>
      <div className="eff__row">
        <span className="muted small">Endurance at this rate</span>
        <span className="small strong">{enduranceMin === null ? '–' : `${Math.round(enduranceMin)} min`}</span>
      </div>
      <div className="meter">
        <div className="meter__target" style={{ left: `${(lo / scaleMax) * 100}%`, width: `${((hi - lo) / scaleMax) * 100}%` }} />
        <div className="meter__fill" style={{ width: `${pct}%` }} />
      </div>
      <div className="eff__row muted small">
        <span>0</span>
        <span>
          Target {lo} to {hi} min
        </span>
      </div>
    </section>
  )
}
