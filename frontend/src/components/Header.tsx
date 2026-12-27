import { AIRCRAFT } from '../aircraft'
import { fmtDuration, radioSignal } from '../format'
import type { CommandName, Telemetry } from '../types'
import type { Theme } from '../useTheme'
import { ButtonLabel, HoldButton } from './HoldButton'

interface HeaderProps {
  data: Telemetry | null
  online: boolean
  sendCommand: (name: CommandName) => void
  theme: Theme
  onToggleTheme: () => void
}

/** 0–4 bars from a SiK RSSI value (0–255). */
function rssiBars(rssi: number | null | undefined): number {
  if (rssi === null || rssi === undefined) return 0
  return rssi > 160 ? 4 : rssi > 120 ? 3 : rssi > 80 ? 2 : rssi > 40 ? 1 : 0
}

function Signal({ label, bars, tone }: { label: string; bars: number; tone: 'ok' | 'caution' | 'off' }) {
  const fill = tone === 'caution' ? 'var(--caution-strong)' : 'var(--ink)'
  return (
    <div className={`signal signal--${tone}`}>
      <svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <rect key={i} x={i * 5} y={10 - i * 3.33} width="3" height={4 + i * 3.33} fill={i < bars ? fill : 'var(--line)'} />
        ))}
      </svg>
      <span>{label}</span>
    </div>
  )
}

const STATUS_TEXT = { sending: 'Sending…', accepted: 'Accepted', denied: 'Denied', no_reply: 'No reply', failed: 'Not sent' }
const STATUS_SHOWN_S = 5

export function Header({ data, online, sendCommand, theme, onToggleTheme }: HeaderProps) {
  const linkUp = online && !!data?.link.connected
  const armed = !!data?.armed
  // No signal reading at all is normal on a USB cable, so it is not a warning
  const rssi = linkUp ? radioSignal(data) : null
  const weak = rssi !== null && rssi < AIRCRAFT.weakRssi

  /** What happened to the last press of this button, shown on the button itself */
  const status = (name: CommandName) => {
    const c = data?.command
    if (!online || !data || !c || c.name !== name) return null
    return c.status === 'sending' || data.time - c.time < STATUS_SHOWN_S ? STATUS_TEXT[c.status] : null
  }

  let sub = 'Backend offline'
  if (online && !linkUp) sub = 'No telemetry'
  else if (linkUp) sub = !armed ? 'Disarmed' : data?.armed_at ? `Armed for ${fmtDuration(data.time - data.armed_at)}` : 'Armed'

  return (
    <header className="header panel">
      <div className="header__id">
        <svg width="30" height="30" viewBox="0 0 30 30" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M4 15h22" />
          <path d="M15 9v12" />
          <circle cx="6" cy="9" r="3.5" />
          <circle cx="24" cy="9" r="3.5" />
          <circle cx="15" cy="24" r="3" />
        </svg>
        <div className="header__text">
          <span className="header__name">{AIRCRAFT.name}</span>
          <span className={`header__sub ${!linkUp ? 'text-warning' : ''}`}>{sub}</span>
        </div>
      </div>

      <div className="header__mode">
        <span className="muted small">Mode</span>
        <span className={`mode-pill ${linkUp ? '' : 'is-stale'}`}>{data?.mode ?? '–'}</span>
      </div>

      <div className="header__signals">
        <Signal label={linkUp ? 'Telemetry' : 'No telemetry'} bars={rssiBars(rssi)} tone={!linkUp ? 'off' : weak ? 'caution' : 'ok'} />
        <Signal label="No video yet" bars={0} tone="off" />
        <button type="button" className="btn btn--quiet" onClick={onToggleTheme}>
          {theme === 'night' ? 'Day view' : 'Night view'}
        </button>
      </div>

      <div className="header__actions">
        {armed ? (
          <>
            <button type="button" className="btn btn--primary" disabled={!linkUp} onClick={() => sendCommand('rtl')}>
              <ButtonLabel text="Return home" status={status('rtl')} />
            </button>
            <button type="button" className="btn" disabled={!linkUp} onClick={() => sendCommand('land')}>
              <ButtonLabel text="Land here" status={status('land')} />
            </button>
            <HoldButton label="Hold to disarm" variant="danger" disabled={!linkUp} status={status('disarm')} onConfirm={() => sendCommand('disarm')} />
          </>
        ) : (
          <HoldButton label="Hold to arm" disabled={!linkUp} status={status('arm')} onConfirm={() => sendCommand('arm')} />
        )}
      </div>
    </header>
  )
}
