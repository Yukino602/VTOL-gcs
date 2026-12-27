import { memo, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { CameraControls, ContactShadows, Environment, Lightformer } from '@react-three/drei'
import * as THREE from 'three'
import type { Telemetry } from '../../types'
import type { Theme } from '../../useTheme'
import { compassTexture } from './geometry'
import { PartCard } from './PartCard'
import { partHealth, PARTS, type PartId, type Vec3 } from './parts'
import { VtolModel } from './VtolModel'

const HOME_VIEW: Vec3 = [-1.15, 0.72, -1.55]
const HOME_TARGET: Vec3 = [0, -0.03, 0.05]
const FLOOR_Y = -0.32
const RING = 15 // px, radius of the ring around the picked part

const STAGE = {
  night: { ink: '#b5b7ba', accent: '#d4f04a', shadow: 0.65, light: 2.2, env: 0.85 },
  day: { ink: '#43546a', accent: '#1550d6', shadow: 0.4, light: 2.4, env: 1 },
}

/** Camera position and target. Phones get more distance, so the wings fit across the narrow screen. */
function shot(eye: THREE.Vector3, at: THREE.Vector3, narrow: boolean): [number, number, number, number, number, number] {
  const from = narrow ? eye.clone().sub(at).multiplyScalar(1.6).add(at) : eye
  return [from.x, from.y, from.z, at.x, at.y, at.z]
}

interface StageProps {
  data: Telemetry | null
  isStale: (m: string) => boolean
  linkUp: boolean
  theme: Theme
}

/**
 * Studio reflections built here, not downloaded, so this works with no internet.
 * memo matters: without it every telemetry update would build them again, 10 times a second.
 */
const StudioLight = memo(function StudioLight({ intensity }: { intensity: number }) {
  return (
    <Environment resolution={512} frames={1} environmentIntensity={intensity}>
      <Lightformer intensity={3} position={[0, 4, 0]} rotation-x={Math.PI / 2} scale={[5, 2, 1]} />
      <Lightformer intensity={2} position={[-4, 1, -1]} rotation-y={Math.PI / 2} scale={[4, 1, 1]} />
      <Lightformer intensity={1.5} position={[4, 1, 2]} rotation-y={-Math.PI / 2} scale={[4, 0.6, 1]} />
    </Environment>
  )
})

/** Compass under the aircraft. It turns so its N always points to real north. */
function CompassFloor({ heading, theme, reducedMotion }: { heading: number | null; theme: Theme; reducedMotion: boolean }) {
  const ref = useRef<THREE.Group>(null)
  const invalidate = useThree((s) => s.invalidate)
  const texture = useMemo(() => compassTexture(STAGE[theme].ink, STAGE[theme].accent), [theme])
  useEffect(() => () => texture.dispose(), [texture])
  useEffect(() => invalidate(), [heading, texture, invalidate])
  useFrame((_, dt) => {
    if (!ref.current || heading === null) return
    const goal = THREE.MathUtils.degToRad(heading)
    const diff = THREE.MathUtils.euclideanModulo(goal - ref.current.rotation.y + Math.PI, Math.PI * 2) - Math.PI
    ref.current.rotation.y += diff * (reducedMotion ? 1 : 1 - Math.exp(-Math.min(dt, 0.05) * 6))
    if (Math.abs(diff) > 0.001) invalidate()
  })
  return (
    <group ref={ref} position={[0, FLOOR_Y, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <circleGeometry args={[1.12, 96]} />
        <meshBasicMaterial map={texture} transparent opacity={heading === null ? 0.35 : 0.9} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  )
}

/**
 * Sits inside the model so its anchors move with the aircraft. Each frame it places the
 * page's marker buttons over their parts and joins the picked one to its card.
 */
function MarkerTracker({ selected, wrap, line }: { selected: PartId | null; wrap: RefObject<HTMLDivElement | null>; line: RefObject<SVGPathElement | null> }) {
  const root = useRef<THREE.Group>(null)
  const p = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera, size }) => {
    if (!root.current || !wrap.current) return
    root.current.updateWorldMatrix(true, false)
    for (const part of PARTS) {
      const el = wrap.current.querySelector<HTMLElement>(`[data-part="${part.id}"]`)
      if (!el) continue
      p.set(...part.anchor).applyMatrix4(root.current.matrixWorld).project(camera)
      const x = (p.x * 0.5 + 0.5) * size.width
      const y = (-p.y * 0.5 + 0.5) * size.height
      el.style.visibility = 'visible' // hidden by CSS until it has a place
      el.style.transform = `translate(${x - 16}px, ${y - 16}px)`
      if (part.id !== selected || !line.current) continue
      const card = wrap.current.querySelector<HTMLElement>('.part-card')
      const head = card?.querySelector<HTMLElement>('.part-card__head')
      if (!card || !head) continue
      const width = head.offsetWidth
      if (card.offsetTop > 40) {
        // Phone: the callout sits below, so the line drops onto a bar above the name
        const top = card.offsetTop + head.offsetTop - 8
        line.current.setAttribute('d', `M${x} ${Math.min(y + RING, top)}V${top}M${card.offsetLeft + head.offsetLeft} ${top}h${width}`)
        continue
      }
      // From the edge of the ring to the callout, then on under the part's name
      const left = card.offsetLeft + head.offsetLeft
      const shelf = card.offsetTop + head.offsetTop + head.offsetHeight - card.scrollTop
      const gap = Math.min(1, RING / Math.max(1, Math.hypot(left - x, shelf - y)))
      line.current.setAttribute('d', `M${x + (left - x) * gap} ${y + (shelf - y) * gap}L${left} ${shelf}h${width}`)
    }
  })
  return <group ref={root} />
}

export default function AircraftStage({ data, isStale, linkUp, theme }: StageProps) {
  const [selected, setSelected] = useState<PartId | null>(null)
  const [hovered, setHovered] = useState<PartId | null>(null)
  const [inside, setInside] = useState(false)
  const [previewTilt, setPreviewTilt] = useState(0)
  const controls = useRef<CameraControls>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const line = useRef<SVGPathElement>(null)
  const reducedMotion = useMemo(() => matchMedia('(prefers-reduced-motion: reduce)').matches, [])

  const part = PARTS.find((p) => p.id === selected) ?? null
  const seeInside = inside || !!part?.internal
  const live = linkUp && !isStale('ATTITUDE')
  const connected = data?.ages.HEARTBEAT !== undefined // now or earlier
  const look = STAGE[theme]

  const isNarrow = () => (wrap.current?.clientWidth ?? 1000) <= 620
  const lookFrom = (eye: THREE.Vector3, at: THREE.Vector3) =>
    void controls.current?.setLookAt(...shot(eye, at, isNarrow()), !reducedMotion)

  // Must stay the same function between renders, or React would re-run it and reset the view each time
  const attachControls = useCallback((c: CameraControls | null) => {
    controls.current = c
    const narrow = (wrap.current?.clientWidth ?? 1000) <= 620
    void c?.setLookAt(...shot(new THREE.Vector3(...HOME_VIEW), new THREE.Vector3(...HOME_TARGET), narrow), false)
  }, [])

  const goHome = () => {
    setSelected(null)
    lookFrom(new THREE.Vector3(...HOME_VIEW), new THREE.Vector3(...HOME_TARGET))
  }
  const select = (id: PartId) => {
    if (id === selected) return goHome()
    const p = PARTS.find((x) => x.id === id)!
    setSelected(id)
    // Aim to the side of the part (or below it on a phone) so the card doesn't cover it
    const eye = new THREE.Vector3(...p.view)
    const at = new THREE.Vector3(...p.anchor)
    const distance = eye.distanceTo(at)
    if (distance > 0.6) at.multiplyScalar(0.75) // far views keep more of the aircraft in frame
    const right = at.clone().sub(eye).cross(new THREE.Vector3(0, 1, 0)).normalize()
    if (isNarrow()) at.y -= distance * 0.33
    else at.addScaledVector(right, distance * 0.18)
    lookFrom(eye, at)
  }

  let status = ''
  if (!connected) status = 'No aircraft connected'
  else if (data?.ages.ATTITUDE === undefined) status = 'Waiting for attitude data'
  else if (data?.attitude.roll == null || data.attitude.pitch == null) status = 'No attitude data'
  else if (!live) status = 'Showing the last known position'

  return (
    <div
      ref={wrap}
      className="stage"
      style={{ cursor: hovered ? 'pointer' : undefined }}
      onKeyDown={(e) => e.key === 'Escape' && goHome()}
    >
        <Canvas
          frameloop="demand"
          dpr={[1, 2]}
          shadows
          gl={{ toneMapping: THREE.NeutralToneMapping }}
          camera={{ position: HOME_VIEW, fov: 34, near: 0.02, far: 20 }}
          onPointerMissed={() => selected && goHome()}
          aria-label="3D model of the aircraft"
        >
          <hemisphereLight args={['#dfeaf3', '#3a4753', look.light * 0.5]} />
          {/* Looking inside, all the shadow detail goes to the body, so even small chips cast a crisp one */}
          <directionalLight
            key={seeInside ? 'inside' : 'outside'}
            position={[-1.6, 3, -1.4]}
            intensity={look.light * (seeInside ? 1.25 : 1)}
            castShadow
            shadow-mapSize={seeInside ? [4096, 4096] : [2048, 2048]}
            shadow-bias={seeInside ? -0.00005 : -0.0004}
            shadow-normalBias={seeInside ? 0.0004 : 0.01}
          >
            <orthographicCamera attach="shadow-camera" args={seeInside ? [-0.38, 0.38, 0.38, -0.38, 2.5, 5] : [-1.2, 1.2, 1.2, -1.2, 0.5, 6]} />
          </directionalLight>
          <StudioLight intensity={look.env * (seeInside ? 1.7 : 1)} />

          <CompassFloor heading={data?.hud.heading ?? null} theme={theme} reducedMotion={reducedMotion} />
          <ContactShadows position={[0, FLOOR_Y + 0.002, 0]} scale={3} far={0.7} blur={2.2} opacity={look.shadow} resolution={512} />

          <VtolModel
            data={data}
            live={live}
            previewTilt={connected ? 0 : previewTilt}
            reducedMotion={reducedMotion}
            hovered={hovered}
            selected={selected}
            seeInside={seeInside}
            onHover={setHovered}
            onSelect={select}
            onSkin={() => selected && goHome()}
          >
            <MarkerTracker selected={selected} wrap={wrap} line={line} />
          </VtolModel>

          <CameraControls
            ref={attachControls}
            minDistance={0.07}
            maxDistance={4.2}
            maxPolarAngle={Math.PI * 0.56}
            smoothTime={0.35}
            mouseButtons={{ left: 1, middle: 0, right: 0, wheel: 0 }}
            touches={{ one: 64, two: 1024, three: 0 }}
          />
        </Canvas>
        <div className="stage__markers">
          {PARTS.filter((p) => !p.insideOnly || seeInside).map((p) => (
            <button
              key={p.id}
              type="button"
              data-part={p.id}
              className={`marker marker--${partHealth(p, data, isStale).health} ${p.id === selected ? 'marker--on' : ''} ${p.id === hovered ? 'marker--hover' : ''}`}
              aria-label={p.name}
              aria-pressed={p.id === selected}
              onClick={() => select(p.id)}
              onPointerEnter={() => setHovered(p.id)}
              onPointerLeave={() => setHovered(null)}
            >
              <span className="marker__dot" />
              <span className="marker__name">{p.name}</span>
            </button>
          ))}
        </div>

      {part && (
        <>
          <svg className="stage__leader" aria-hidden="true">
            <path ref={line} />
          </svg>
          <PartCard part={part} data={data} isStale={isStale} onClose={() => goHome()} />
        </>
      )}

      {status && <div className="stage__status">{status}</div>}

      <div className="stage__tools">
        <button type="button" className={`seg ${seeInside ? 'seg--on' : ''}`} aria-pressed={seeInside} disabled={!!part?.internal} onClick={() => setInside(!inside)}>
          See inside
        </button>
        <button type="button" className="seg seg--icon" aria-label="Zoom in" onClick={() => void controls.current?.dolly((controls.current?.distance ?? 1) * 0.25, true)}>+</button>
        <button type="button" className="seg seg--icon" aria-label="Zoom out" onClick={() => void controls.current?.dolly((controls.current?.distance ?? 1) * -0.3, true)}>−</button>
        <button type="button" className="seg" onClick={() => goHome()}>Reset view</button>
      </div>

      {!connected && (
        <label className="stage__preview">
          <span>Try the rotor tilt</span>
          <input type="range" min="0" max="90" value={previewTilt} onChange={(e) => setPreviewTilt(Number(e.target.value))} />
          <output>{previewTilt}°</output>
        </label>
      )}
    </div>
  )
}
