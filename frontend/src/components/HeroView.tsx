import { lazy, Suspense, useState } from 'react'
import { AIRCRAFT } from '../aircraft'
import { fmt } from '../format'
import type { Telemetry } from '../types'
import { fromHome, type Place } from '../useHistory'
import type { Theme } from '../useTheme'
import { Horizon } from './Horizon'
import { MapView } from './MapView'
import { StageBoundary } from './StageBoundary'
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
  track: Place[][]
  isStale: (m: string) => boolean
  linkUp: boolean
  theme: Theme
}

/** Big view: the 3D aircraft, the camera (with horizon and tapes) or the map. */
export function HeroView({ data, track, isStale, linkUp, theme }: HeroViewProps) {
  const [view, setView] = useState<View>('aircraft')
  const [cam, setCam] = useState<(typeof CAMERAS)[number]['id']>('main')
  const camera = CAMERAS.find((c) => c.id === cam) ?? CAMERAS[0]

  const roll = data?.attitude.roll ?? null
  const pitch = data?.attitude.pitch ?? null
  const height = data?.position.relative_alt ?? null
  const place = fromHome(data?.home, data?.position.lat, data?.position.lon)
  const speedOld = isStale('VFR_HUD')
  const positionOld = isStale('GLOBAL_POSITION_INT')
  const attitudeOld = isStale('ATTITUDE')
  const mapProps = { track, place, heading: data?.hud.heading ?? null, stale: positionOld }
  const recording = linkUp && !!data?.link.recording

  let cameraNote = 'No camera feed yet. Showing the attitude horizon.'
  if (roll === null || pitch === null) cameraNote = 'No attitude data'
  else if (attitudeOld) cameraNote = 'Not updating. Showing the last known attitude.'
  const cameraAlert = attitudeOld || roll === null || pitch === null

  return (
    <section className={`hero hero--${view}`} aria-label="Main view">
      <div className="hero__view">
        {view === 'aircraft' && (
          <StageBoundary>
            <Suspense fallback={<div className="stage"><div className="stage__status">Loading the 3D model</div></div>}>
              <AircraftStage data={data} isStale={isStale} linkUp={linkUp} theme={theme} />
            </Suspense>
          </StageBoundary>
        )}

        {view === 'camera' && (
          <>
            <div className="hero__layer" style={{ background: camera.sky }}>
              {/* Until the Pi camera is connected, the background is an artificial horizon driven by attitude. */}
              <Horizon roll={roll} pitch={pitch} ground={camera.ground} stale={attitudeOld} />
            </div>
            <div className="hero__cams">
              {CAMERAS.map((c) => (
                <button key={c.id} type="button" className={`seg ${c.id === cam ? 'seg--on' : ''}`} onClick={() => setCam(c.id)}>
                  {c.label}
                </button>
              ))}
            </div>
            <div className={`hero__novideo ${cameraAlert ? 'hero__novideo--alert' : ''}`}>{cameraNote}</div>
            <Tape side="left" title="Airspeed" unit="m/s" value={data?.hud.airspeed ?? null} pxPerUnit={10} step={2} bug={AIRCRAFT.cruiseSpeed} stale={speedOld} />
            <Tape side="right" title="Height" unit={`m, limit ${AIRCRAFT.heightLimit}`} value={height} pxPerUnit={4} step={5} limit={AIRCRAFT.heightLimit} stale={positionOld} />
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
        <div className="hero__chip" title={recording ? 'Recording telemetry' : 'Not recording'}>
          <span className={`dot ${recording ? 'dot--rec' : ''}`} />
          <span className="hero__chip-text">{recording ? 'Recording telemetry' : 'Not recording'}</span>
        </div>
      </div>

      <dl className="strip">
        {([
          ['Airspeed', fmt(data?.hud.airspeed), 'm/s', speedOld],
          ['Height', fmt(height), 'm', positionOld],
          ['Climb', fmt(data?.hud.climb), 'm/s', speedOld],
          ['Heading', fmt(data?.hud.heading, 0), '°', speedOld],
          ['From home', fmt(place && Math.hypot(place.north, place.east), 0), 'm', positionOld],
        ] as const).map(([label, value, unit, old]) => (
          <div key={label} className={old ? 'is-stale' : ''}>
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
