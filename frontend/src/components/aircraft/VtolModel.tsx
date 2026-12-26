import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { clamp } from '../../format'
import type { Telemetry } from '../../types'
import {
  bladeGeometry,
  bodyGeometry,
  elevonAxis,
  elevonGeometry,
  elevonPivot,
  innerEdgeGeometry,
  PROP_RADIUS,
  tipEdgeGeometry,
  wingGeometry,
  wingletGeometry,
} from './geometry'
import type { PartId } from './parts'

const rad = THREE.MathUtils.degToRad

interface Highlight {
  hovered: PartId | null
  selected: PartId | null
  seeInside: boolean
  onHover: (id: PartId | null) => void
  onSelect: (id: PartId) => void
}
const HighlightContext = createContext<Highlight | null>(null)
const GlowContext = createContext(0)

/** Groups the meshes of one clickable part: hover and selection light it up. */
function Part({ id, children }: { id: PartId; children: ReactNode }) {
  const h = useContext(HighlightContext)!
  const glow = h.selected === id ? 0.3 : h.hovered === id ? 0.16 : 0
  return (
    <group
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation()
        if (e.delta < 6) h.onSelect(id) // a drag is a camera move, not a click
      }}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation()
        h.onHover(id)
      }}
      onPointerOut={() => h.onHover(null)}
    >
      <GlowContext.Provider value={glow}>{children}</GlowContext.Provider>
    </group>
  )
}

const FINISH = {
  paint: { color: '#e4e9ed', roughness: 0.42, metalness: 0.05 },
  carbon: { color: '#262d35', roughness: 0.5, metalness: 0.25 },
  metal: { color: '#8b97a3', roughness: 0.28, metalness: 0.85 },
  pack: { color: '#2f5f8a', roughness: 0.55, metalness: 0.1 },
  board: { color: '#1f6b54', roughness: 0.6, metalness: 0.1 },
  glass: { color: '#0c1319', roughness: 0.08, metalness: 0.4 },
} as const

function Finish({ of, shell = false }: { of: keyof typeof FINISH; shell?: boolean }) {
  const glow = useContext(GlowContext)
  const { seeInside } = useContext(HighlightContext)!
  const ghost = shell && seeInside
  return (
    <meshStandardMaterial
      key={ghost ? 'ghost' : 'solid'}
      {...FINISH[of]}
      emissive="#d6248f"
      emissiveIntensity={glow}
      side={THREE.DoubleSide}
      transparent={ghost}
      opacity={ghost ? 0.16 : 1}
      depthWrite={!ghost}
    />
  )
}

/** Clicks should pass through the see-through shell to the parts inside. */
const noRaycast = () => null

function Motor({ spin }: { spin: (g: THREE.Group | null, blur: THREE.Mesh | null) => void }) {
  const prop = useRef<THREE.Group>(null)
  const blur = useRef<THREE.Mesh>(null)
  useEffect(() => spin(prop.current, blur.current), [spin])
  return (
    <>
      <mesh position={[0, 0.03, 0]}>
        <cylinderGeometry args={[0.031, 0.031, 0.034, 32]} />
        <Finish of="metal" />
      </mesh>
      <mesh position={[0, 0.054, 0]}>
        <cylinderGeometry args={[0.026, 0.032, 0.012, 32]} />
        <Finish of="carbon" />
      </mesh>
      <group ref={prop} position={[0, 0.068, 0]}>
        <mesh>
          <cylinderGeometry args={[0.012, 0.018, 0.018, 24]} />
          <Finish of="metal" />
        </mesh>
        {[0, Math.PI].map((a) => (
          <mesh key={a} geometry={bladeGeometry} rotation={[0, a, 0]} castShadow>
            <Finish of="carbon" />
          </mesh>
        ))}
      </group>
      <mesh ref={blur} position={[0, 0.069, 0]} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[0.03, PROP_RADIUS, 64]} />
        <meshBasicMaterial color="#9fb2c2" transparent opacity={0.2} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
    </>
  )
}

function HalfWing({ side, elevonRef }: { side: 1 | -1; elevonRef: React.RefObject<THREE.Group | null> }) {
  const { seeInside } = useContext(HighlightContext)!
  const pass = seeInside ? { raycast: noRaycast } : {}
  return (
    <group scale={[side, 1, 1]}>
      {[wingGeometry, innerEdgeGeometry, tipEdgeGeometry].map((g, i) => (
        <mesh key={i} geometry={g} castShadow {...pass}>
          <Finish of="paint" shell />
        </mesh>
      ))}
      <mesh geometry={wingletGeometry} position={[0.748, 0.018, 0]} rotation={[0, 0, rad(78)]} castShadow>
        <Finish of="carbon" />
      </mesh>
      {/* Navigation lights: red on the left, green on the right, like every aircraft */}
      <mesh position={[0.752, 0.018, 0.075]}>
        <sphereGeometry args={[0.009, 16, 16]} />
        <meshBasicMaterial color={side === 1 ? '#2fe07f' : '#ff4438'} toneMapped={false} />
      </mesh>
      <Part id={side === 1 ? 'elevon-right' : 'elevon-left'}>
        <group ref={elevonRef} position={elevonPivot}>
          <mesh geometry={elevonGeometry} castShadow>
            <Finish of="carbon" />
          </mesh>
        </group>
      </Part>
      {/* Boom that carries the tilting rotor */}
      <mesh position={[0.42, -0.004, -0.16]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <capsuleGeometry args={[0.015, 0.44, 8, 20]} />
        <Finish of="carbon" />
      </mesh>
    </group>
  )
}

interface VtolModelProps extends Highlight {
  data: Telemetry | null
  live: boolean
  /** Tilt to show when there is no aircraft connected */
  previewTilt: number
  reducedMotion: boolean
  /** Markers that should move with the aircraft */
  children?: ReactNode
}

export function VtolModel({ data, live, previewTilt, reducedMotion, children, ...highlight }: VtolModelProps) {
  const invalidate = useThree((s) => s.invalidate)
  const body = useRef<THREE.Group>(null)
  const tiltLeft = useRef<THREE.Group>(null)
  const tiltRight = useRef<THREE.Group>(null)
  const elevonLeft = useRef<THREE.Group>(null)
  const elevonRight = useRef<THREE.Group>(null)
  const props = useRef<{ prop: THREE.Group; blur: THREE.Mesh }[]>([])
  const now = useRef({ roll: 0, pitch: 0, tilt: 0, left: 0, right: 0 })

  const spinners = useMemo(
    () =>
      [0, 1, 2].map((i) => (prop: THREE.Group | null, blur: THREE.Mesh | null) => {
        if (!prop || !blur) return
        // Park the blades at an angle. Lined up with the tilt hinge, a tilted rotor would still look level
        if (props.current[i]?.prop !== prop) prop.rotation.y = i === 1 ? -0.9 : 0.9
        props.current[i] = { prop, blur }
      }),
    [],
  )

  // The canvas only draws when something changes, to save the laptop battery
  useEffect(() => invalidate(), [data, previewTilt, live, invalidate])

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    const servo = (pwm: number | null | undefined) => (pwm ? clamp((pwm - 1500) / 500, -1, 1) * 25 : 0)
    // With the link lost these hold their last values, so the model freezes as last seen
    const goal = {
      roll: data?.attitude.roll ?? 0,
      pitch: data?.attitude.pitch ?? 0,
      tilt: data ? (data.servos.tilt_deg ?? previewTilt) : previewTilt,
      left: servo(data?.servos.elevons[0]),
      right: servo(data?.servos.elevons[1]),
    }
    const n = now.current
    const ease = reducedMotion ? 1 : 1 - Math.exp(-dt * 8)
    let moving = false
    for (const k of Object.keys(goal) as (keyof typeof goal)[]) {
      n[k] += (goal[k] - n[k]) * ease
      if (Math.abs(goal[k] - n[k]) > 0.02) moving = true
    }
    body.current?.rotation.set(rad(n.pitch), 0, rad(-n.roll), 'YXZ')
    if (tiltLeft.current) tiltLeft.current.rotation.x = rad(-n.tilt)
    if (tiltRight.current) tiltRight.current.rotation.x = rad(-n.tilt)
    // The left wing is a mirrored copy, so its hinge axis turns the other way
    elevonLeft.current?.setRotationFromAxisAngle(elevonAxis, rad(n.left))
    elevonRight.current?.setRotationFromAxisAngle(elevonAxis, rad(n.right))

    props.current.forEach(({ prop, blur }, i) => {
      const pwm = data?.servos.motors[i]
      const power = live && data?.armed && pwm ? clamp((pwm - 1000) / 1000, 0, 1) : 0
      const running = power > 0.02
      blur.visible = running || (i < 2 && data?.servos.tilt_deg == null && previewTilt > 0)
      if (running && !reducedMotion) {
        prop.rotation.y += (i === 1 ? -1 : 1) * dt * (10 + power * 28)
        moving = true
      }
    })
    if (moving) invalidate()
  })

  const pass = highlight.seeInside ? { raycast: noRaycast } : {}

  return (
    <HighlightContext.Provider value={highlight}>
      <group ref={body}>
        <mesh geometry={bodyGeometry} scale={[1, 0.86, 1]} castShadow {...pass}>
          <Finish of="paint" shell />
        </mesh>
        <HalfWing side={1} elevonRef={elevonRight} />
        <HalfWing side={-1} elevonRef={elevonLeft} />

        {([-1, 1] as const).map((s) => (
          <Part key={s} id={s === 1 ? 'front-right' : 'front-left'}>
            <group position={[0.42 * s, 0, -0.4]}>
              <mesh rotation={[0, 0, Math.PI / 2]}>
                <cylinderGeometry args={[0.022, 0.022, 0.052, 24]} />
                <Finish of="metal" />
              </mesh>
              <group ref={s === 1 ? tiltRight : tiltLeft}>
                <Motor spin={spinners[s === 1 ? 1 : 0]} />
              </group>
            </group>
          </Part>
        ))}

        <Part id="rear">
          <group position={[0, 0.026, 0.55]}>
            <mesh position={[0, 0, 0]}>
              <cylinderGeometry args={[0.028, 0.034, 0.03, 24]} />
              <Finish of="carbon" />
            </mesh>
            <Motor spin={spinners[2]} />
          </group>
        </Part>

        <Part id="gps">
          <mesh position={[0, 0.078, 0.2]}>
            <cylinderGeometry args={[0.032, 0.036, 0.016, 32]} />
            <Finish of="carbon" />
          </mesh>
        </Part>

        <Part id="pitot">
          <mesh position={[0, 0, -0.68]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.0045, 0.0065, 0.12, 16]} />
            <Finish of="metal" />
          </mesh>
        </Part>

        <Part id="camera">
          <mesh position={[0, -0.074, -0.47]}>
            <cylinderGeometry args={[0.026, 0.03, 0.02, 32]} />
            <Finish of="carbon" />
          </mesh>
          <mesh position={[0, -0.106, -0.47]}>
            <sphereGeometry args={[0.032, 32, 32]} />
            <Finish of="carbon" />
          </mesh>
          <mesh position={[0, -0.112, -0.496]} rotation={[Math.PI / 2 - 0.2, 0, 0]}>
            <cylinderGeometry args={[0.016, 0.016, 0.016, 32]} />
            <Finish of="glass" />
          </mesh>
        </Part>

        <Part id="payload">
          <mesh position={[0, -0.088, -0.08]} castShadow>
            <boxGeometry args={[0.1, 0.034, 0.17]} />
            <Finish of="carbon" />
          </mesh>
          {[-0.022, 0.022].map((x) => (
            <mesh key={x} position={[x, -0.107, -0.12]}>
              <cylinderGeometry args={[0.012, 0.012, 0.008, 24]} />
              <Finish of="glass" />
            </mesh>
          ))}
        </Part>

        <Part id="battery">
          <mesh position={[0, 0.0, -0.27]}>
            <boxGeometry args={[0.086, 0.07, 0.2]} />
            <Finish of="pack" />
          </mesh>
          {[-0.33, -0.21].map((z) => (
            <mesh key={z} position={[0, 0, z]}>
              <boxGeometry args={[0.089, 0.073, 0.016]} />
              <Finish of="carbon" />
            </mesh>
          ))}
        </Part>
        <Part id="controller">
          <mesh position={[0, 0.012, 0.02]}>
            <boxGeometry args={[0.07, 0.008, 0.09]} />
            <Finish of="board" />
          </mesh>
          <mesh position={[0, 0.021, 0.02]}>
            <boxGeometry args={[0.026, 0.008, 0.026]} />
            <Finish of="carbon" />
          </mesh>
        </Part>
        <Part id="radio">
          <mesh position={[0, -0.006, 0.31]}>
            <boxGeometry args={[0.03, 0.016, 0.06]} />
            <Finish of="pack" />
          </mesh>
          <mesh position={[0, -0.105, 0.33]}>
            <cylinderGeometry args={[0.004, 0.004, 0.16, 12]} />
            <Finish of="carbon" />
          </mesh>
        </Part>

        {/* Landing legs */}
        {([-1, 1] as const).map((s) => (
          <group key={s}>
            {[-0.2, 0.12].map((z) => (
              <mesh key={z} position={[0.115 * s, -0.135, z]} rotation={[0, 0, rad(28 * s)]} castShadow>
                <cylinderGeometry args={[0.006, 0.006, 0.17, 12]} />
                <Finish of="carbon" />
              </mesh>
            ))}
            <mesh position={[0.155 * s, -0.21, -0.04]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <capsuleGeometry args={[0.008, 0.42, 6, 12]} />
              <Finish of="carbon" />
            </mesh>
          </group>
        ))}
        {children}
      </group>
    </HighlightContext.Provider>
  )
}
