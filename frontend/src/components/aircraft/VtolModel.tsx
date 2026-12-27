import { useContext, useEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { clamp } from '../../format'
import type { Telemetry } from '../../types'
import { Finish, Part } from './Finish'
import {
  bodyGeometry,
  elevonAxis,
  elevonGeometry,
  elevonPivot,
  legGeometry,
  nacelleGeometry,
  noseGeometry,
  payloadGeometry,
  seamGeometry,
  sparGeometry,
  tailEdgeGeometry,
  tailGeometry,
  wingGeometry,
  wingTipGeometry,
} from './geometry'
import { Battery, FlightController, Harness, Receiver, SpeedController, TelemetryRadio } from './Electronics'
import { GimbalCamera, Gps, Rotor, TiltHead, TiltServo } from './Hardware'
import { HighlightContext, noRaycast, shellEvents, type Highlight } from './highlight'

const rad = THREE.MathUtils.degToRad
const ROTOR_X = 0.4
const PIVOT: [number, number] = [0.034, -0.15] // height and length position of the tilt axle

/** One half of the wing. The left half is a mirrored copy. */
function HalfWing({ side, elevonRef }: { side: 1 | -1; elevonRef: RefObject<THREE.Group | null> }) {
  const highlight = useContext(HighlightContext)!
  const { seeInside } = highlight
  const shell = shellEvents(highlight)
  return (
    <group scale={[side, 1, 1]}>
      <mesh geometry={wingGeometry} castShadow={!seeInside} receiveShadow {...shell}>
        <Finish of="paint" shell />
      </mesh>
      <mesh geometry={wingTipGeometry} castShadow={!seeInside} {...shell}>
        <Finish of="charcoal" shell />
      </mesh>
      {/* Carbon spar that stiffens the foam wing */}
      <mesh geometry={sparGeometry} position={[0.35, 0.062, -0.012]} rotation={[0, 0, Math.PI / 2 + 0.028]} castShadow receiveShadow>
        <Finish of="carbon" />
      </mesh>
      {/* Navigation lights: red on the left, green on the right, like every aircraft */}
      <mesh position={[0.735, 0.086, -0.032]}>
        <sphereGeometry args={[0.006, 16, 16]} />
        <meshBasicMaterial color={side === 1 ? '#2fe07f' : '#ff4438'} toneMapped={false} />
      </mesh>
      <Part id={side === 1 ? 'elevon-right' : 'elevon-left'}>
        <group ref={elevonRef} position={elevonPivot}>
          <mesh geometry={elevonGeometry} castShadow>
            <Finish of="charcoal" />
          </mesh>
        </group>
        {/* Control horn under the elevon */}
        <mesh position={[0.56, 0.052, 0.118]}>
          <boxGeometry args={[0.002, 0.024, 0.012]} />
          <Finish of="plastic" />
        </mesh>
      </Part>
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
  const now = useRef({ roll: 0, pitch: 0, tiltLeft: 0, tiltRight: 0, left: 0, right: 0 })

  const spinners = useMemo(
    () =>
      [0, 1, 2].map((i) => (prop: THREE.Group | null, blur: THREE.Mesh | null) => {
        if (!prop || !blur) return
        // Park the blades at an angle. Lined up with the tilt hinge, a tilted rotor would still look level
        if (props.current[i]?.prop !== prop) prop.rotation.y = i === 1 ? -0.5 : 0.5
        props.current[i] = { prop, blur }
      }),
    [],
  )

  // The canvas only draws when something changes, to save the laptop battery
  useEffect(() => invalidate(), [data, previewTilt, live, invalidate])

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    const servo = (pwm: number | null | undefined) => (pwm ? clamp((pwm - 1500) / 500, -1, 1) * 25 : 0)
    const [left, right] = data?.servos.tilt_deg ?? []
    const n = now.current
    // With the link lost these hold their last values, so the model freezes as last seen
    const goal = {
      roll: data?.attitude.roll ?? n.roll, // unknown is not level, so keep the last pose
      pitch: data?.attitude.pitch ?? n.pitch,
      tiltLeft: left ?? right ?? previewTilt,
      tiltRight: right ?? left ?? previewTilt,
      left: servo(data?.servos.elevons[0]),
      right: servo(data?.servos.elevons[1]),
    }
    const ease = reducedMotion ? 1 : 1 - Math.exp(-dt * 8)
    let moving = false
    n.roll += Math.round((goal.roll - n.roll) / 360) * 360 // from 179° to -179° is 2°, not a full roll
    for (const k of Object.keys(goal) as (keyof typeof goal)[]) {
      n[k] += (goal[k] - n[k]) * ease
      if (Math.abs(goal[k] - n[k]) > 0.02) moving = true
    }
    body.current?.rotation.set(rad(n.pitch), 0, rad(-n.roll), 'YXZ')
    if (tiltLeft.current) tiltLeft.current.rotation.x = rad(-n.tiltLeft)
    if (tiltRight.current) tiltRight.current.rotation.x = rad(-n.tiltRight)
    // The left wing is a mirrored copy, so its hinge axis turns the other way
    elevonLeft.current?.setRotationFromAxisAngle(elevonAxis, rad(n.left))
    elevonRight.current?.setRotationFromAxisAngle(elevonAxis, rad(n.right))

    props.current.forEach(({ prop, blur }, i) => {
      const pwm = data?.servos.motors[i]
      const power = live && data?.armed && pwm ? clamp((pwm - 1000) / 1000, 0, 1) : 0
      const running = power > 0.02
      blur.visible = running || (i < 2 && left == null && right == null && previewTilt > 0)
      if (running && !reducedMotion) {
        prop.rotation.y += (i === 1 ? -1 : 1) * dt * (10 + power * 28)
        moving = true
      }
    })
    if (moving) invalidate()
  })

  const shell = shellEvents(highlight)

  return (
    <HighlightContext.Provider value={highlight}>
      <group ref={body}>
        <mesh geometry={bodyGeometry} castShadow={!highlight.seeInside} receiveShadow {...shell}>
          <Finish of="paint" shell />
        </mesh>
        <mesh geometry={noseGeometry} castShadow={!highlight.seeInside} {...shell}>
          <Finish of="charcoal" shell />
        </mesh>
        <mesh geometry={seamGeometry} raycast={noRaycast}>
          <Finish of="seam" shell />
        </mesh>
        <HalfWing side={1} elevonRef={elevonRight} />
        <HalfWing side={-1} elevonRef={elevonLeft} />

        {([-1, 1] as const).map((s) => (
          <Part key={s} id={s === 1 ? 'front-right' : 'front-left'}>
            <mesh geometry={nacelleGeometry} position={[ROTOR_X * s, 0, 0]} castShadow>
              <Finish of="charcoal" />
            </mesh>
            <group position={[ROTOR_X * s, ...PIVOT]}>
              <TiltServo side={s} />
              <group ref={s === 1 ? tiltRight : tiltLeft}>
                <TiltHead />
                <group position={[0, 0.038, 0]}>
                  <Rotor kind="front" reverse={s === 1} spin={spinners[s === 1 ? 1 : 0]} />
                </group>
              </group>
            </group>
          </Part>
        ))}

        <Part id="rear">
          <group position={[0, 0.054, 0.42]}>
            <mesh position={[0, 0.003, 0]}>
              <cylinderGeometry args={[0.018, 0.024, 0.012, 32]} />
              <Finish of="charcoal" />
            </mesh>
            <group position={[0, 0.009, 0]}>
              <Rotor kind="rear" spin={spinners[2]} />
            </group>
          </group>
        </Part>

        {/* V tail, behind the rear rotor so its wash passes underneath */}
        <Part id="tail">
          {([-1, 1] as const).map((s) => (
            <group key={s} scale={[s, 1, 1]}>
              <group position={[0.008, 0.036, 0.535]} rotation={[0, 0, rad(40)]}>
                <mesh geometry={tailGeometry} castShadow>
                  <Finish of="paint" />
                </mesh>
                <mesh geometry={tailEdgeGeometry} castShadow>
                  <Finish of="charcoal" />
                </mesh>
              </group>
            </group>
          ))}
        </Part>

        <Part id="gps">
          <group position={[0, 0.062, 0.245]}>
            <Gps />
          </group>
        </Part>

        <Part id="pitot">
          <mesh position={[0, -0.012, -0.515]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.0028, 0.004, 0.1, 20]} />
            <Finish of="steel" />
          </mesh>
          <mesh position={[0, -0.012, -0.468]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.007, 0.012, 0.014, 24]} />
            <Finish of="plastic" />
          </mesh>
        </Part>

        <Part id="camera">
          <group position={[0, -0.077, -0.29]}>
            <GimbalCamera />
          </group>
        </Part>

        <Part id="payload">
          <mesh geometry={payloadGeometry} castShadow>
            <Finish of="charcoal" />
          </mesh>
          {/* Rangefinder: one lens sends light, the other sees it come back */}
          {[-0.014, 0.014].map((x) => (
            <mesh key={x} position={[x, -0.112, -0.02]}>
              <cylinderGeometry args={[0.0085, 0.0085, 0.006, 28]} />
              <Finish of="glass" />
            </mesh>
          ))}
        </Part>

        <Part id="battery">
          <Battery />
        </Part>
        <Part id="esc">
          <group position={[0, -0.034, 0.066]}>
            <SpeedController />
          </group>
        </Part>
        <Part id="controller">
          <group position={[0, -0.018, 0.066]}>
            <FlightController />
          </group>
        </Part>
        <Part id="receiver">
          <group position={[-0.022, -0.016, 0.125]}>
            <Receiver />
          </group>
        </Part>
        <Part id="radio">
          <group position={[0.006, -0.012, 0.2]}>
            <TelemetryRadio />
          </group>
        </Part>
        {highlight.seeInside && <Harness />}

        {[-0.19, 0.15].map((z) => (
          <group key={z} position={[0, 0, z]}>
            <mesh geometry={legGeometry} castShadow>
              <Finish of="carbon" />
            </mesh>
            {[-0.19, 0.19].map((x) => (
              <mesh key={x} position={[x, -0.234, 0]}>
                <sphereGeometry args={[0.009, 20, 14]} />
                <Finish of="plastic" />
              </mesh>
            ))}
          </group>
        ))}
        {children}
      </group>
    </HighlightContext.Provider>
  )
}
