import { lazy, Suspense, useState } from 'react'
import { AIRCRAFT } from '../aircraft'
import { clamp, fmt } from '../format'
import type { Telemetry } from '../types'
import type { Sample } from '../useHistory'
import type { Theme } from '../useTheme'
import { MapView } from './MapView'
import { Tape } from './Tape'

// The 3D code is large, so it loads on its own and never delays the readings
const AircraftStage = lazy(() => import('./aircraft/AircraftStage'))

const VIEWS = [
  { id: 'aircraft', label: 'Aircraft' },
  { id: 'camera', label: 'Camera' },
  { id: 'map', label: 'Map' },
] as const
type View = (typeof VIEWS)[number]['id']

const CAMERAS = [
  { id: 'main', label: 'Gimbal', sky: '#7FA3C2', ground: '#5E7048' },
  { id: 'thermal', label: 'Thermal', sky: '#1E1630', ground: '#3B2350' },
  { id: 'fpv', label: 'Nose', sky: '#93AFC6', ground: '#6A6A50' },
] as const

interface HeroViewProps {
  data: Telemetry | null
  samples: Sample[]
  isStale: (m: string) => boolean
  linkUp: boolean
  theme: Theme
}

/** Big view: the 3D aircraft, the camera (with horizon and tapes) or the map. */
export function HeroView({ data, samples, isStale, linkUp, theme }: HeroViewProps) {
  const [view, setView] = useState<View>('aircraft')
  const [cam, setCam] = useState<(typeof CAMERAS)[number]['id']>('main')
  const camera = CAMERAS.find((c) => c.id === cam) ?? CAMERAS[0]

  const roll = data?.attitude.roll ?? 0
  const pitch = data?.attitude.pitch ?? 0
  const last = samples[samples.length - 1]
  const north = last?.north ?? null
  const east = last?.east ?? null
  const mapProps = { samples, north, east, heading: data?.hud.heading ?? null }
  const fromHome = north !== null && east !== null ? Math.hypot(north, east) : null
  const hudOld = isStale('VFR_HUD')

  return (
    <section className={`hero hero--${view}`} aria-label="Main view">
      <div className="hero__view">
        {view === 'aircraft' && (
          <Suspense fallback={<div className="stage"><div className="stage__status">Loading the 3D model</div></div>}>
            <AircraftStage data={data} isStale={isStale} linkUp={linkUp} theme={theme} />
          </Suspense>
        )}

        {view === 'camera' && (
          <>
            <div className="hero__layer" style={{ background: camera.sky }}>
              {/* Until the Pi camera is connected, the background is an artificial horizon driven by attitude. */}
              <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" className="hero__layer" aria-hidden="true">
                <g transform={`rotate(${-roll} 800 450) translate(0 ${clamp(pitch, -30, 30) * 12})`}>
                  <rect x="-1000" y="450" width="3600" height="2000" fill={camera.ground} />
                  <path d="M-1000 450h3600" stroke="#fff" strokeWidth="2" opacity="0.6" />
                  {[-20, -10, 10, 20].map((p) => (
                    <g key={p} opacity="0.75">
                      <path d={`M${p % 20 === 0 ? 700 : 740} ${450 - p * 12}h${p % 20 === 0 ? 200 : 120}`} stroke="#fff" strokeWidth="2.5" />
                      <text x="915" y={455 - p * 12} className="hero__pitch-label">{Math.abs(p)}</text>
                    </g>
                  ))}
                </g>
                <path d="M752 450h30l10 12 8-12 8 12 10-12h30" stroke="#FFD24A" strokeWidth="4" fill="none" />
              </svg>
            </div>
            <div className="hero__cams">
              {CAMERAS.map((c) => (
                <button key={c.id} type="button" className={`seg ${c.id === cam ? 'seg--on' : ''}`} onClick={() => setCam(c.id)}>
                  {c.label}
                </button>
              ))}
            </div>
            <div className="hero__novideo">No camera feed yet. Showing the attitude horizon.</div>
            <Tape side="left" title="Airspeed" unit="m/s" value={data?.hud.airspeed ?? null} pxPerUnit={10} step={2} bug={AIRCRAFT.cruiseSpeed} />
            <Tape side="right" title="Height" unit={`m, limit ${AIRCRAFT.heightLimit}`} value={data?.hud.alt ?? null} pxPerUnit={4} step={5} limit={AIRCRAFT.heightLimit} />
            <button type="button" className="hero__pip" onClick={() => setView('map')} aria-label="Open the map">
              <MapView {...mapProps} compact />
              <span className="hero__pip-label">Map</span>
            </button>
          </>
        )}

        {view === 'map' && (
          <div className="hero__layer">
            <MapView {...mapProps} />
          </div>
        )}

        <div className="hero__views" role="group" aria-label="Choose the main view">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" className={`seg ${v.id === view ? 'seg--on' : ''}`} aria-pressed={v.id === view} onClick={() => setView(v.id)}>
              {v.label}
            </button>
          ))}
        </div>
        <div className="hero__chip" title={data?.link.recording ? 'Recording telemetry' : 'Not recording'}>
          <span className={`dot ${data?.link.recording ? 'dot--rec' : ''}`} />
          <span className="hero__chip-text">{data?.link.recording ? 'Recording telemetry' : 'Not recording'}</span>
        </div>
      </div>

      <dl className={`strip ${hudOld ? 'is-stale' : ''}`}>
        {([
          ['Airspeed', fmt(data?.hud.airspeed), 'm/s'],
          ['Height', fmt(data?.hud.alt), 'm'],
          ['Climb', fmt(data?.hud.climb), 'm/s'],
          ['Heading', fmt(data?.hud.heading, 0), '°'],
          ['From home', fmt(fromHome, 0), 'm'],
        ] as const).map(([label, value, unit]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {value}
              <span>{unit}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
