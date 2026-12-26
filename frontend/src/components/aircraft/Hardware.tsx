import { useEffect, useMemo, useRef } from 'react'
import { RoundedBox } from '@react-three/drei'
import * as THREE from 'three'
import { Finish, type FinishName } from './Finish'
import { bar, FRONT, REAR } from './geometry'
import type { Vec3 } from './parts'

/* The parts you can see from outside, at the sizes on their product pages (metres). Inside: Electronics.tsx */

function Box({ size, at = [0, 0, 0], of }: { size: Vec3; at?: Vec3; of: FinishName }) {
  return (
    <mesh position={at} castShadow>
      <boxGeometry args={size} />
      <Finish of={of} />
    </mesh>
  )
}

function Wire({ points, radius = 0.0016, of }: { points: Vec3[]; radius?: number; of: FinishName }) {
  const key = JSON.stringify(points)
  const geometry = useMemo(() => bar(JSON.parse(key) as Vec3[], radius, 28), [key, radius])
  useEffect(() => () => geometry.dispose(), [geometry])
  return (
    <mesh geometry={geometry}>
      <Finish of={of} />
    </mesh>
  )
}

export type SpinRef = (turning: THREE.Group | null, blur: THREE.Mesh | null) => void

/** Motor and propeller. Everything bolted to the bell is in the turning group. */
export function Rotor({ kind, reverse = false, spin }: { kind: 'front' | 'rear'; reverse?: boolean; spin: SpinRef }) {
  const { motor, prop, radius } = kind === 'front' ? FRONT : REAR
  const turning = useRef<THREE.Group>(null)
  const blur = useRef<THREE.Mesh>(null)
  useEffect(() => spin(turning.current, blur.current), [spin])
  return (
    <>
      <mesh geometry={motor.base}>
        <Finish of="anodised" />
      </mesh>
      <mesh geometry={motor.copper}>
        <Finish of="copper" />
      </mesh>
      <group ref={turning}>
        <mesh geometry={motor.bell} castShadow>
          <Finish of="anodised" />
        </mesh>
        <mesh geometry={motor.shaft}>
          <Finish of="steel" />
        </mesh>
        <mesh geometry={motor.nut}>
          <Finish of="steel" />
        </mesh>
        <mesh geometry={prop} position={[0, motor.hubY, 0]} scale={[1, 1, reverse ? -1 : 1]} castShadow>
          <Finish of="carbon" />
        </mesh>
      </group>
      <mesh ref={blur} position={[0, motor.hubY + 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]} visible={false} raycast={() => null}>
        <ringGeometry args={[radius * 0.12, radius, 72]} />
        <meshBasicMaterial color="#9fb2c2" transparent opacity={0.16} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
    </>
  )
}

/** The part of the tilt mechanism that turns: two carbon side plates and the motor plate. */
export function TiltHead() {
  return (
    <>
      {[-0.031, 0.031].map((x) => (
        <group key={x}>
          <Box size={[0.0025, 0.046, 0.026]} at={[x, 0.014, 0]} of="carbon" />
          <mesh position={[x * 1.06, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.0085, 0.0085, 0.004, 24]} />
            <Finish of="steel" />
          </mesh>
        </group>
      ))}
      <Box size={[0.064, 0.003, 0.05]} at={[0, 0.0365, 0]} of="carbon" />
    </>
  )
}

/** The part that stays on the wing: axle, servo and push rod. Servo not chosen yet, so standard size. */
export function TiltServo({ side }: { side: 1 | -1 }) {
  return (
    <>
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.005, 0.005, 0.07, 20]} />
        <Finish of="steel" />
      </mesh>
      <Box size={[0.02, 0.036, 0.04]} at={[side * 0.036, 0.004, 0.066]} of="plastic" />
      <Box size={[0.018, 0.003, 0.054]} at={[side * 0.036, 0.012, 0.066]} of="plastic" />
      <mesh position={[side * 0.049, 0.008, 0.055]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.009, 0.009, 0.004, 20]} />
        <Finish of="steel" />
      </mesh>
      <Wire points={[[side * 0.05, 0.015, 0.052], [side * 0.045, 0.012, 0.03], [side * 0.037, 0.009, 0.004]]} radius={0.0013} of="steel" />
    </>
  )
}

/** GPS puck on a short mast, away from the motor wiring. Not chosen yet. */
export function Gps() {
  return (
    <>
      <mesh position={[0, 0.012, 0]}>
        <cylinderGeometry args={[0.004, 0.006, 0.028, 16]} />
        <Finish of="carbon" />
      </mesh>
      <mesh position={[0, 0.031, 0]} castShadow>
        <cylinderGeometry args={[0.024, 0.026, 0.011, 48]} />
        <Finish of="plastic" />
      </mesh>
      <mesh position={[0, 0.0366, -0.013]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.0045, 3, Math.PI / 6]} />
        <Finish of="white" />
      </mesh>
    </>
  )
}

/** Two-axis camera on a yoke, hung on rubber dampers. Not chosen yet. */
export function GimbalCamera() {
  return (
    <>
      <Box size={[0.05, 0.003, 0.05]} at={[0, -0.002, 0]} of="carbon" />
      {[-0.018, 0.018].flatMap((x) =>
        [-0.018, 0.018].map((z) => (
          <mesh key={`${x}${z}`} position={[x, 0.004, z]}>
            <sphereGeometry args={[0.0045, 16, 12]} />
            <Finish of="silicone" />
          </mesh>
        )),
      )}
      <mesh position={[0, -0.011, 0]}>
        <cylinderGeometry args={[0.014, 0.014, 0.016, 32]} />
        <Finish of="anodised" />
      </mesh>
      <Box size={[0.066, 0.005, 0.016]} at={[0, -0.02, 0]} of="anodised" />
      {[-0.031, 0.031].map((x) => (
        <group key={x}>
          <Box size={[0.005, 0.034, 0.016]} at={[x, -0.036, 0]} of="anodised" />
          <mesh position={[x, -0.05, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.011, 0.011, 0.007, 28]} />
            <Finish of="anodised" />
          </mesh>
        </group>
      ))}
      <group position={[0, -0.05, 0]} rotation={[-0.3, 0, 0]}>
        <RoundedBox args={[0.048, 0.034, 0.036]} radius={0.008} smoothness={4} castShadow>
          <Finish of="plastic" />
        </RoundedBox>
        <mesh position={[-0.007, 0, -0.022]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.0125, 0.0135, 0.01, 36]} />
          <Finish of="anodised" />
        </mesh>
        <mesh position={[-0.007, 0, -0.0245]} scale={[1, 1, 0.45]}>
          <sphereGeometry args={[0.0105, 32, 20]} />
          <Finish of="glass" />
        </mesh>
        <mesh position={[0.014, 0.003, -0.0185]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.005, 0.005, 0.003, 24]} />
          <Finish of="glass" />
        </mesh>
      </group>
    </>
  )
}
