import { useState } from 'react'
import { fmt } from '../format'
import type { Telemetry } from '../types'
import type { Sample } from '../useHistory'
import { Stat } from './Stat'

type Tab = 'power' | 'motors' | 'sensors' | 'log'
const TABS: [Tab, string][] = [
  ['power', 'Power by phase'],
  ['motors', 'Motors'],
  ['sensors', 'Payload sensors'],
  ['log', 'Flight log'],
]

type Phase = 'Hover' | 'Transition' | 'Cruise' | 'Ground'

function phaseOf(mode: string | null, power: number | null): Phase {
  if (!mode || power === null || power < 50) return 'Ground'
  if (mode.startsWith('Transition')) return 'Transition'
  if (mode === 'Forward flight' || mode === 'Return home') return 'Cruise'
  return 'Hover'
}

const PHASE_FILL: Record<Phase, string> = {
  Hover: 'var(--phase-hover)',
  Transition: 'var(--accent-soft)',
  Cruise: 'var(--phase-cruise)',
  Ground: 'var(--surface)',
}

function PowerTab({ data, samples, windowS }: { data: Telemetry | null; samples: Sample[]; windowS: number }) {
  const W = 600
  const top = 22
  const bottom = 126
  const now = data?.time ?? Date.now() / 1000
  const points = samples.filter((s) => s.power !== null) as (Sample & { power: number })[]
  const max = Math.max(100, ...points.map((s) => s.power)) * 1.1
  const x = (t: number) => W - ((now - t) / windowS) * W
  const y = (p: number) => bottom - (p / max) * (bottom - top)

  // Shaded bands for each run of the same flight phase
  const bands: { phase: Phase; x0: number; x1: number }[] = []
  for (const s of points) {
    const phase = phaseOf(s.mode, s.power)
    const last = bands[bands.length - 1]
    if (last && last.phase === phase) last.x1 = x(s.t)
    else bands.push({ phase, x0: x(s.t), x1: x(s.t) })
  }

  const avg = (phase: Phase) => {
    const vals = points.filter((s) => phaseOf(s.mode, s.power) === phase).map((s) => s.power)
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null
  }
  const transitionVals = points.filter((s) => phaseOf(s.mode, s.power) === 'Transition').map((s) => s.power)
  const { voltage, current } = data?.battery ?? { voltage: null, current: null }
  const nowW = voltage !== null && current !== null ? voltage * current : null

  return (
    <div className="power">
      <svg viewBox={`0 0 ${W} 150`} className="power__chart" role="img" aria-label="Power draw over the last five minutes by flight phase">
        <rect x="0" y={top} width={W} height={bottom - top} fill="var(--phase-ground)" />
        {bands.map((b, i) => (
          <g key={i}>
            <rect x={b.x0} y={top} width={Math.max(1, b.x1 - b.x0)} height={bottom - top} fill={PHASE_FILL[b.phase]} />
            {b.x1 - b.x0 > 60 && b.phase !== 'Ground' && (
              <text x={b.x0 + 4} y={14} className={`power__phase ${b.phase === 'Transition' ? 'power__phase--accent' : ''}`}>
                {b.phase}
              </text>
            )}
          </g>
        ))}
        {points.length > 1 && (
          <polyline
            points={points.map((s) => `${x(s.t)},${y(s.power)}`).join(' ')}
            fill="none"
            stroke="var(--ink)"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
        )}
        {points.length < 2 && (
          <text x={W / 2} y={80} textAnchor="middle" className="power__empty">
            Collecting power data…
          </text>
        )}
        <text x="0" y="146" className="power__axis">5 min ago</text>
        <text x={W} y="146" textAnchor="end" className="power__axis">Now</text>
      </svg>
      <div className="grid-2">
        <Stat label="Now" value={fmt(nowW, 0)} unit="W" size="lg" />
        <Stat label="Hover average" value={fmt(avg('Hover'), 0)} unit="W" size="lg" />
        <Stat label="Transition peak" value={fmt(transitionVals.length ? Math.max(...transitionVals) : null, 0)} unit="W" size="lg" />
        <Stat label="Cruise average" value={fmt(avg('Cruise'), 0)} unit="W" size="lg" />
      </div>
    </div>
  )
}

function MotorsTab({ data, isStale }: { data: Telemetry | null; isStale: (m: string) => boolean }) {
  const stale = isStale('SERVO_OUTPUT_RAW')
  const motors = data?.servos.motors ?? []
  const tilt = data?.servos.tilt_deg ?? null
  const pct = (pwm: number | null | undefined) => (pwm ? ((pwm - 1000) / 1000) * 100 : null)
  const rows: [string, number | null | undefined, string][] = [
    ['Front left', motors[0], fmt(tilt, 0)],
    ['Front right', motors[1], fmt(tilt, 0)],
    ['Rear', motors[2], 'Fixed'],
  ]
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Motor</th>
            <th>Output</th>
            <th>Signal</th>
            <th>Tilt</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, pwm, t]) => (
            <tr key={name} className={stale ? 'is-stale' : ''}>
              <td>{name}</td>
              <td className="num">{fmt(pct(pwm), 0)} %</td>
              <td className="num">{pwm ?? '–'} µs</td>
              <td className="num">{t}{t !== 'Fixed' && t !== '–' ? '°' : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">
        {stale ? 'Motor outputs are not updating.' : 'Speed, current and temperature need ESC telemetry (not in the message contract yet).'}
      </p>
    </div>
  )
}

const PAYLOAD_LABELS: Record<string, [string, string]> = {
  temp_c: ['Payload temperature', '°C'],
  humidity: ['Humidity', '%'],
  lidar_m: ['Rangefinder', 'm'],
}

function SensorsTab({ data, isStale }: { data: Telemetry | null; isStale: (m: string) => boolean }) {
  const entries = Object.entries(data?.payload ?? {})
  if (entries.length === 0) return <p className="muted">No payload sensor values received yet.</p>
  return (
    <div className="grid-auto">
      {entries.map(([name, value]) => {
        const [label, unit] = PAYLOAD_LABELS[name] ?? [name, '']
        return (
          <Stat
            key={name}
            label={label}
            value={fmt(value, name === 'humidity' ? 0 : 1)}
            unit={unit}
            size="lg"
            tone={isStale(`payload.${name}`) ? 'muted' : 'normal'}
          />
        )
      })}
    </div>
  )
}

function LogTab({ data }: { data: Telemetry | null }) {
  const messages = data?.messages ?? []
  if (messages.length === 0) return <p className="muted">Nothing logged yet.</p>
  return (
    <ul className="log">
      {messages.map((m, i) => (
        <li key={`${m.time}-${i}`} className={`log__item log__item--${m.level}`}>
          <time>{new Date(m.time * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time>
          <span>{m.text}</span>
        </li>
      ))}
    </ul>
  )
}

interface DetailsTabsProps {
  data: Telemetry | null
  samples: Sample[]
  windowS: number
  isStale: (messageType: string) => boolean
}

export function DetailsTabs({ data, samples, windowS, isStale }: DetailsTabsProps) {
  const [tab, setTab] = useState<Tab>('power')
  return (
    <section className="panel details" aria-label="Details">
      <div className="details__tabs" role="tablist">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`tab ${tab === id ? 'tab--on' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="details__body">
        {tab === 'power' && <PowerTab data={data} samples={samples} windowS={windowS} />}
        {tab === 'motors' && <MotorsTab data={data} isStale={isStale} />}
        {tab === 'sensors' && <SensorsTab data={data} isStale={isStale} />}
        {tab === 'log' && <LogTab data={data} />}
      </div>
    </section>
  )
}
