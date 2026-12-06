import type { CommandName, Telemetry } from '../types'
import { HoldButton } from './HoldButton'

interface StatusBarProps {
  data: Telemetry | null
  socketOpen: boolean
  sendCommand: (name: CommandName) => void
}

export function StatusBar({ data, socketOpen, sendCommand }: StatusBarProps) {
  const linkUp = socketOpen && !!data?.link.connected
  const armed = !!data?.armed

  let linkText = 'Backend offline'
  if (socketOpen) linkText = linkUp ? 'Telemetry OK' : 'No telemetry'

  return (
    <header className="statusbar">
      <div className="statusbar__left">
        <div className="statusbar__name">Tri-VTOL 1</div>
        <div className={`pill ${armed ? 'pill--armed' : ''}`}>{armed ? 'Armed' : 'Disarmed'}</div>
        <div className="statusbar__mode">{data?.mode ?? '–'}</div>
      </div>

      <div className="statusbar__right">
        <div className={`link ${linkUp ? 'link--ok' : 'link--down'}`}>
          <span className="link__dot" />
          {linkText}
        </div>
        {armed ? (
          <>
            <button type="button" className="btn" disabled={!linkUp} onClick={() => sendCommand('rtl')}>
              Return home
            </button>
            <button type="button" className="btn" disabled={!linkUp} onClick={() => sendCommand('land')}>
              Land here
            </button>
            <HoldButton
              label="Hold to disarm"
              variant="danger"
              disabled={!linkUp}
              onConfirm={() => sendCommand('disarm')}
            />
          </>
        ) : (
          <HoldButton label="Hold to arm" disabled={!linkUp} onConfirm={() => sendCommand('arm')} />
        )}
      </div>
    </header>
  )
}
