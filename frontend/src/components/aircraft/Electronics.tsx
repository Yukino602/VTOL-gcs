import * as THREE from 'three'
import { Finish, type FinishName } from './Finish'
import { boardFace, Kit, plate, sheet, type KitParts } from './kit'
import type { Vec3 } from './parts'
import {
  antennaPrint, chipMark, ESC_PADS, escBoard, FC_SMALL, flightBoard, PACK, packPrint,
  radioPrint, receiverBoard, XR1_PADS, XR1_SMALL, type BoardPrint, type Small,
} from './prints'

/*
 * What you see with "See inside". Modelled from product photos and datasheet sizes, in millimetres.
 * Each component is built once, when the 3D view first loads.
 */

function Pieces({ of }: { of: KitParts }) {
  return of.map(([finish, geometry]) => (
    <mesh key={finish} geometry={geometry} castShadow receiveShadow>
      <Finish of={finish} />
    </mesh>
  ))
}

function BoardTop({ geometry, art, y }: { geometry: THREE.BufferGeometry; art: BoardPrint; y: number }) {
  return (
    <mesh geometry={geometry} position={[0, y / 1000 + 0.00002, 0]} receiveShadow>
      <meshPhysicalMaterial map={art.map} roughnessMap={art.surface} metalnessMap={art.surface} roughness={1} metalness={1} />
    </mesh>
  )
}

/** Print on a flat surface facing up. Sizes and position in millimetres. */
function Print({ map, size, at, turn = 0 }: { map: THREE.Texture; size: [number, number]; at: Vec3; turn?: number }) {
  return (
    <mesh position={[at[0] / 1000, at[1] / 1000, at[2] / 1000]} rotation={[-Math.PI / 2, 0, turn]} receiveShadow>
      <planeGeometry args={[size[0] / 1000, size[1] / 1000]} />
      <meshStandardMaterial map={map} transparent depthWrite={false} roughness={0.6} polygonOffset polygonOffsetFactor={-2} />
    </mesh>
  )
}

const solderSmall = (k: Kit, list: Small[], y: number) => list.forEach(([of, x, z, along, l]) => k.smd(of, x, y, z, along, l))
const CORNERS = [-15.25, 15.25].flatMap((x) => [-15.25, 15.25].map((z): [number, number, number] => [x, z, 2]))

/* --- Speed controller: 43 x 45.5 mm --------------------------------------- */

const escShape = plate(45.5, 43, 3, CORNERS)
const escFace = boardFace(escShape, 45.5, 43)
const esc = (() => {
  const k = new Kit().add('fr4', sheet(escShape, 2), [0, 1, 0])
  for (const x of [-12.2, -5.8, 5.8, 12.2]) {
    for (const z of [-10.2, -3.4, 3.4, 10.2]) {
      for (const under of [1, -1]) {
        k.box('epoxy', [5.1, 1, 6], [x, under * 1.55, z], 0.12)
        for (const p of [-1.9, -0.63, 0.63, 1.9]) k.box('solder', [0.5, 0.22, 0.7], [x + p, under * 1.14, z + 3.1])
      }
    }
  }
  for (const z of [-7, 0, 7]) k.qfn(0, 1, z, 3.2)
  for (const s of [-1, 1]) {
    ESC_PADS.forEach((z) => {
      k.box('gold', [0.5, 2.1, 4.9], [s * 22.7, 0, z]) // plating wraps over the board edge
      k.add('solder', new THREE.SphereGeometry(2.1, 18, 10).scale(1.1, 0.42, 0.95), [s * 20, 1.1, z])
    })
    k.add('solder', new THREE.SphereGeometry(3, 20, 12).scale(1.05, 0.5, 0.8), [s * 6, 1.1, -18.8])
  }
  // Big capacitor that soaks up voltage spikes from the motors
  k.turned('epoxy', [[0, 0], [4.6, 0], [5, 0.5], [5, 1.4], [4.75, 1.8], [5, 2.3], [5, 20.6], [4.6, 21]], [10.5, -5, -30], [0, 0, Math.PI / 2])
  k.cylinder('solder', 4.5, 0.2, [-10.6, -5, -30], 'x')
  k.box('white', [16, 0.1, 2.4], [1.5, 0.02, -30])
  for (const s of [-1, 1]) k.wire('solder', [[10.4, -5, -30 + s * 2], [12.4, -4, -29 + s * 2], [s * 6 + 2, 0.4, -21.4]], 0.4)
  return k.build()
})()

export const SpeedController = () => (
  <>
    <Pieces of={esc} />
    <BoardTop geometry={escFace} art={escBoard} y={1} />
  </>
)

/* --- Flight controller: our STM32G474 board, 36 x 36 mm -------------------- */

const fcShape = plate(36, 36, 3.4, CORNERS.map(([x, z]) => [x, z, 2]))
const fcFace = boardFace(fcShape, 36, 36)
const stmMark = chipMark(10, ['STM32G474', 'ARM  M4F', '170 MHz'])
const fc = (() => {
  const k = new Kit().add('fr4', sheet(fcShape, 1.6), [0, 0.8, 0])
  k.qfp(0, 0.8, 0, 10, 16, 0.5)
  k.qfn(10.6, 0.8, -2.2, 3, 2.6).qfn(-10.8, 0.8, -1.6, 2.6, 2.6)
  k.box('solder', [3.2, 0.9, 2.5], [-10.8, 1.3, 3.2], 0.25) // crystal
  k.box('epoxy', [4.2, 2.2, 4.2], [-10.4, 1.9, 6.2 + 0.4], 0.5) // power inductor
  solderSmall(k, FC_SMALL, 0.8)
  k.box('led', [0.9, 0.5, 0.6], [6.6, 1.1, -8.8]).box('solder', [1.6, 0.3, 0.7], [6.6, 0.95, -8.8])
  // USB-C, a hollow metal shell on the nose edge
  const shell = plate(8.9, 3.2, 1.55)
  shell.holes.push(plate(8.2, 2.5, 1.2))
  k.add('solder', new THREE.ExtrudeGeometry(shell, { depth: 7.2, bevelEnabled: false }), [0, -2.4, -18.6])
  k.box('epoxy', [6.4, 0.7, 5.6], [0, -2.4, -14.8])
  k.socket(-6.5, -4.7, 14.6, 6, 1).socket(5, -4.7, 14.6, 5, 1)
  for (const [x, z] of CORNERS) {
    // Rubber mounts keep motor vibration out of the gyro
    const rubber: [number, number][] = [[2.1, 0], [3.7, 0.3], [3.9, 1], [3.9, 5.2], [3.7, 5.9], [2.1, 6.2]]
    k.turned('silicone', rubber, [x, -7, z]).turned('silicone', rubber, [x, -14.6, z])
    k.turned('silicone', [[2.1, 0], [3.5, 0.2], [3.5, 1.2], [2.1, 1.4]], [x, 0.8, z])
    k.add('nylon', new THREE.CylinderGeometry(3.15, 3.15, 3, 6), [x, 3.7, z], [0, 0.3, 0])
    const thread: [number, number][] = Array.from({ length: 25 }, (_, i) => [i % 2 ? 1.5 : 1.22, i * 0.25])
    k.turned('nylon', [...thread, [0, 6]], [x, 4.6, z], undefined, 18)
    k.cylinder('nylon', 1.5, 32, [x, -11, z], 'y', 14)
  }
  return k.build()
})()

export const FlightController = () => (
  <>
    <Pieces of={fc} />
    <BoardTop geometry={fcFace} art={flightBoard} y={0.8} />
    <Print map={stmMark} size={[9.6, 9.6]} at={[0, 2.33, 0]} />
  </>
)

/* --- Holybro SiK V3: 53 x 28 x 10.7 mm ------------------------------------- */

const antennaGeometry = new THREE.CylinderGeometry(0.00482, 0.00512, 0.08, 40, 1, true)
const radio = (() => {
  const k = new Kit()
  // Two-piece case with a fine joint line
  k.box('case', [28, 6.3, 53], [0, -2.2, 0], 0.9).box('case', [28, 4.3, 53], [0, 3.2, 0], 0.9)
  k.box('epoxy', [27.4, 1.6, 52.4], [0, 1, 0])
  for (const [x, z] of [[-11, 23.5], [11, 23.5], [-11, -23.5], [11, -23.5]]) k.cylinder('epoxy', 1.3, 0.1, [x, -5.36, z])
  // Socket end: 6-pin JST-GH with its cable, and micro USB
  k.box('epoxy', [23, 5, 0.2], [0, -0.4, -26.5])
  k.box('cream', [9.6, 3.6, 0.4], [-5.6, -0.4, -26.6]).box('white', [7.8, 2.4, 2.4], [-5.6, -0.4, -27.8], 0.15)
  const usb = plate(7.6, 2.8, 0.7)
  usb.holes.push(plate(6.9, 2.1, 0.5))
  k.add('solder', new THREE.ExtrudeGeometry(usb, { depth: 1, bevelEnabled: false }), [6.2, -0.6, -27.2])
  k.box('epoxy', [4.6, 0.6, 0.8], [6.2, -0.4, -26.9])
  // Screw-on antenna
  const thread: [number, number][] = Array.from({ length: 19 }, (_, i) => [i % 2 ? 3.15 : 2.8, i * 0.28])
  k.turned('gold', thread, [0, 0, 26.4], [Math.PI / 2, 0, 0])
  k.turned('case', [[3.3, 0], [4.5, 0.3], [4.7, 0.8], [4.7, 7.2], [4.4, 7.8], [3.9, 8]], [0, 0, 30], [Math.PI / 2, 0, 0])
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2
    k.box('case', [0.55, 0.5, 5.6], [Math.cos(a) * 4.8, Math.sin(a) * 4.8, 34], 0, [0, 0, a + Math.PI / 2])
  }
  k.turned('case', [[4, 0], [4.3, 0.4], [4.3, 9.5]], [0, 0, 38], [Math.PI / 2, 0, 0])
  k.box('case', [8.8, 10.4, 10], [0, 0, 51], 2.4)
  k.cylinder('epoxy', 1.7, 9.2, [0, 0, 51.4], 'x').cylinder('solder', 1, 9.4, [0, 0, 51.4], 'x')
  k.turned('case', [[0, 0], [2.4, 0.3], [4.2, 1.8], [4.7, 4], [4.7, 14], [4.3, 14.4], [4.3, 15], [4.75, 15.4], [5.1, 100], [4.6, 104]], [0, -104, 51.4], undefined, 40)
  return k.build()
})()

export const TelemetryRadio = () => (
  <>
    <Pieces of={radio} />
    <Print map={radioPrint} size={[50, 25]} at={[0, 5.4, 0]} turn={Math.PI / 2} />
    <mesh geometry={antennaGeometry} position={[0, -0.048, 0.0514]} rotation={[0, Math.PI / 2, 0]}>
      <meshStandardMaterial map={antennaPrint} transparent depthWrite={false} roughness={0.6} polygonOffset polygonOffsetFactor={-2} />
    </mesh>
  </>
)

/* --- RadioMaster XR1: 13 x 20 mm, antenna end towards the tail ------------- */

const xr1Shape = (() => {
  const s = new THREE.Shape()
  s.moveTo(-6.5, -10).lineTo(6.5, -10).lineTo(6.5, 7.8).lineTo(4.3, 10).lineTo(-6.5, 10).lineTo(-6.5, -10)
  return s
})()
const xr1Face = boardFace(xr1Shape, 13, 20)
const espMark = chipMark(5.4, ['LR1121', 'ELRS'])
const xr1 = (() => {
  const k = new Kit().add('fr4', sheet(xr1Shape, 0.9), [0, 0.45, 0])
  k.qfn(-0.2, 0.45, 1.7, 5.4).qfn(2.6, 0.45, -5.4, 3.4).qfn(-1.5, 0.45, -5.5, 2.4)
  k.box('gold', [2, 0.6, 1.6], [-1.2, 0.75, -2.7], 0.12)
  k.box('cream', [2.6, 0.5, 2.6], [-4, 0.7, -8.2]).cylinder('gold', 1, 1, [-4, 1.2, -8.2]).cylinder('gold', 1.25, 0.5, [-4, 1.5, -8.2])
  k.box('solder', [2.9, 1, 3.6], [4.7, 0.95, 4], 0.2).cylinder('epoxy', 0.85, 0.5, [4.7, 1.6, 4])
  k.box('led', [1.3, 0.6, 1.3], [5, 0.75, 0.6], 0.1)
  k.box('solder', [1.5, 0.8, 1.7], [-5, 0.85, 3.6], 0.15)
  solderSmall(k, XR1_SMALL, 0.45)
  XR1_PADS.forEach((x) => k.box('gold', [1.9, 0.95, 0.15], [x, 0, 10]).add('solder', new THREE.SphereGeometry(0.85, 14, 8).scale(1, 0.6, 1.1), [x, 0.5, 9]))
  k.box('tape', [11.5, 1, 18], [0, -0.95, 0])
  // Thin coax to the T antenna
  k.wire('wireBlack', [[-4, 1.5, -8.6], [-4, 2, -11.5], [-6, 9, -19], [-8, 21, -27], [-9, 24, -36]], 0.55)
  k.box('case', [7, 3.6, 3.4], [-9, 24, -37.4], 0.9)
  k.cylinder('case', 0.75, 62, [-9, 24, -38], 'x', 12)
  for (const s of [-1, 1]) k.add('case', new THREE.CapsuleGeometry(1.15, 3, 4, 14), [-9 + s * 31, 24, -38], [0, 0, Math.PI / 2])
  return k.build()
})()

export const Receiver = () => (
  <group rotation={[0, Math.PI, 0]}>
    <Pieces of={xr1} />
    <BoardTop geometry={xr1Face} art={receiverBoard} y={0.45} />
    <Print map={espMark} size={[5.2, 5.2]} at={[-0.2, 1.28, 1.7]} />
  </group>
)

/* --- Battery: two 6S packs in series, the size of a common 10 000 mAh pack -- */

/** Shrink-wrapped pack: soft corners, and faint ridges where the six cells sit. */
const packGeometry = (() => {
  const { length, w, h } = PACK
  const [N, corner] = [160, 6]
  const straight = [w / 2 - corner, h - corner * 2, w - corner * 2, h - corner * 2, w / 2 - corner]
  const arc = (Math.PI / 2) * corner
  const total = straight.reduce((a, b) => a + b) + arc * 4
  const heading = (n: number): [number, number] => [[-1, 0], [0, 1], [1, 0], [0, -1], [-1, 0]][n] as [number, number]
  const ring: { x: number; y: number }[] = []
  for (let i = 0; i <= N; i++) {
    let s = (i / N) * total
    let [x, y] = [0, -h / 2]
    for (let e = 0; e < 5; e++) {
      const [dx, dy] = heading(e)
      const run = Math.min(s, straight[e])
      x += dx * run
      y += dy * run
      s -= run
      if (s <= 0 || e === 4) break
      const a = Math.min(s, arc) / corner
      const [nx, ny] = [dy, -dx] // towards the inside of the bend
      x += dx * corner * Math.sin(a) + nx * corner * (1 - Math.cos(a))
      y += dy * corner * Math.sin(a) + ny * corner * (1 - Math.cos(a))
      s -= arc
      if (s <= 0) break
    }
    if (Math.abs(Math.abs(x) - w / 2) < 0.01) x -= Math.sign(x) * 0.55 * Math.abs(Math.cos(((y + h / 2) / h) * Math.PI * 6)) ** 6
    ring.push({ x, y })
  }
  const stations = [[0, 0.72], [0.2, 0.9], [1.2, 0.955], [3, 0.985], [6, 1], [length / 2, 1.004], [length - 6, 1], [length - 3, 0.985], [length - 1.2, 0.955], [length - 0.2, 0.9], [length, 0.72]]
  const [pos, uv, index]: number[][] = [[], [], []]
  stations.forEach(([z, k], j) =>
    ring.forEach((p, i) => {
      pos.push(p.x * k, p.y * k, z - length / 2)
      uv.push(1 - z / length, 1 - i / N)
      if (j && i) {
        const [a, b] = [j * (N + 1) + i, (j - 1) * (N + 1) + i]
        index.push(a, b, b - 1, a, b - 1, a - 1)
      }
    }),
  )
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  g.computeVertexNormals()
  return g.scale(0.001, 0.001, 0.001)
})()

const PACK_Z = [-262, -85]
const BALANCE: FinishName[] = ['wireBlack', 'wireWhite', 'wireBlue', 'wireGreen', 'wireYellow', 'wireOrange', 'wireRed']

/** One half of an XT90, lying along x. The clipped corners stop you plugging it in backwards. */
function xt90(k: Kit, at: Vec3, s: 1 | -1) {
  const shape = new THREE.Shape()
  shape.moveTo(-10.5, -5.4).lineTo(7.4, -5.4).lineTo(10.5, -2.6).lineTo(10.5, 2.6).lineTo(7.4, 5.4).lineTo(-10.5, 5.4).lineTo(-10.5, -5.4)
  const body = (l: number, grow: number) =>
    new THREE.ExtrudeGeometry(shape, { depth: l, bevelEnabled: true, bevelSize: 0.5, bevelThickness: 0.5, bevelSegments: 2 })
      .scale(1 + grow, 1 + grow * 1.6, 1)
      .translate(0, 0, -l / 2)
      .rotateY(Math.PI / 2)
  k.add('connector', body(9, 0), [at[0] + s * 5.2, at[1], at[2]])
  for (const d of [11.5, 14, 16.5]) k.add('connector', body(1, d === 14 ? -0.02 : -0.06), [at[0] + s * d, at[1], at[2]])
  k.box('connector', [8, 7.6, 17], [at[0] + s * 14, at[1], at[2]], 0.8)
  for (const p of [-5, 5]) k.cylinder(p > 0 === s > 0 ? 'wireRed' : 'wireBlack', 3.5, 9, [at[0] + s * 21, at[1], at[2] + p], 'x')
}

const power = (() => {
  const k = new Kit()
  for (const z of PACK_Z) {
    for (const s of [-1, 1]) k.box('tape', [48, 38, 0.5], [0, -18, z + s * 82.9])
    // Balance lead: one thin wire per cell, for the charger
    const plug: Vec3 = [-20, 13.4, z + 58]
    k.box('white', [6, 5.8, 20], [plug[0], plug[1], plug[2]], 0.4)
    for (let i = 0; i < 7; i++) k.box('epoxy', [0.2, 1.5, 1.3], [plug[0] - 3, plug[1], plug[2] + (i - 3) * 2.5])
    k.cable(BALANCE, [[-24, -10, z + 83], [-27, -2, z + 87.4], [-22, 9, z + 87], [-10, 13.5, z + 78], [-8, 13.4, z + 64], [-17, 13.4, z + 58]], 0.65, [1.4, 0, 0], [0, 0, 2.5])
    for (const s of [-40, 34]) {
      // Hook-and-loop strap around the pack and through the tray, with a plastic buckle
      const band = plate(71, 60.6, 7)
      band.holes.push(plate(69, 58.6, 6.2))
      k.add('strap', new THREE.ExtrudeGeometry(band, { depth: 19, bevelEnabled: false, curveSegments: 10 }), [0, -18.4, z + s - 9.5])
      k.box('strap', [26, 1.2, 18.4], [-14, 12.6, z + s], 0.4)
      const buckle = plate(9, 24, 2)
      buckle.holes.push(plate(4.4, 19.4, 1))
      k.add('nylon', sheet(buckle, 2.4), [4, 14.4, z + s])
    }
  }
  // Pack 1 joined to pack 2: 22.2 V + 22.2 V = 44.4 V
  k.wire('wireRed', [[-9, -14, -168], [-9, -4, -172], [-6, 9, -173.5], [0, 13.6, -173.5]], 2.9)
  k.wire('wireBlack', [[9, -14, -179], [9, -4, -175], [6, 9, -173.5], [0, 13.6, -173.5]], 2.9)
  k.cylinder('wireBlack', 3.5, 14, [0, 13.6, -173.5], 'x')
  // Main leads to the plug, then on to the speed controller
  k.wire('wireRed', [[14, -26, -179], [28, -27, -174], [41, -27, -160], [42, -27, -90], [42, -25, -22], [41, -14, 4], [36, -1, 19], [30, 3, 24], [22, 3, 24]], 2.9)
  k.wire('wireBlack', [[10, -14, -2], [14, -12, 4], [26, -4, 9], [34, 2, 13], [22, 3, 14]], 2.9)
  xt90(k, [0, 3, 19], 1)
  xt90(k, [0, 3, 19], -1)
  k.wire('wireRed', [[-22, 3, 14], [-32, 2, 16], [-33, -10, 27], [-20, -22, 36], [4, -27, 40], [6, -31, 47]], 2.7)
  k.wire('wireBlack', [[-22, 3, 24], [-29, 1, 25], [-29, -10, 32], [-18, -23, 38], [-8, -29, 42], [-6, -31, 47]], 2.7)
  return k.build()
})()

export const Battery = () => (
  <>
    {PACK_Z.map((z) => (
      <mesh key={z} geometry={packGeometry} position={[0, -0.018, z / 1000]} castShadow receiveShadow>
        <Finish of="shrink" map={packPrint} />
      </mesh>
    ))}
    <Pieces of={power} />
  </>
)

/* --- Tray and wiring ------------------------------------------------------- */

const tray = (() => {
  const k = new Kit()
  const slot = (x: number, y: number, w: number, d: number) => {
    const p = plate(w, d, Math.min(w, d) / 2 - 0.1)
    return new THREE.Path(p.getPoints(8).map((v) => v.add(new THREE.Vector2(x, y))).reverse())
  }
  // Sheets are drawn flat, so length along the aircraft is negative y here
  const base = plate(76, 450, 8)
  base.holes.push(...[100, 60, 20, -20, -60].map((y) => slot(0, y + 60, 30, 16)))
  k.add('carbonPlate', sheet(base, 1.8), [0, -46.4, -122])
  const deck = plate(56, 140, 7)
  deck.holes.push(slot(17, 22, 8, 40), slot(-17, -26, 8, 56))
  k.add('carbonPlate', sheet(deck, 1.5), [0, -17.6, 167])
  for (const x of [-22, 22]) for (const z of [101]) {
    k.add('anodisedRed', new THREE.CylinderGeometry(2.9, 2.9, 27.2, 6), [x, -32.8, z])
    k.turned('solder', [[2.7, 0], [2.7, 1.2], [1.6, 1.9], [0, 1.9]], [x, -17.6, z])
  }
  // Foam block under the far end of the deck
  k.box('tape', [46, 20, 14], [0, -29.2, 226], 1)
  return k.build()
})()

const wiring = (() => {
  const k = new Kit()
  const motor: FinishName[] = ['wireBlack', 'wireBlack', 'wireBlack']
  const servo: FinishName[] = ['wireBrown', 'wireRed', 'wireOrange']
  for (const s of [-1, 1]) {
    k.cable(motor, [[s * 20, -32, 56.1], [s * 32, -29, 57], [s * 50, -8, 52], [s * 72, 34, 44], [s * 120, 52, 38], [s * 240, 55, 34], [s * 370, 56, 26], [s * 398, 48, -10], [s * 400, 44, -62]], 1.7, [0, 0, 6.6], [3, 0, 0])
    // Servo leads: tilt servo and elevon servo on each side
    k.cable(servo, [[s * 16.5, -16.8, 60], [s * 30, -12, 62], [s * 56, 12, 62], [s * 78, 46, 60], [s * 130, 56, 58], [s * 300, 58, 50], [s * 428, 52, 20], [s * 436, 44, -60]], 0.65, [0, 0, 2.2], [1.3, 0, 0])
    k.cable(servo, [[s * 16.5, -16.8, 71], [s * 30, -11, 72], [s * 56, 14, 70], [s * 78, 47, 68], [s * 130, 56, 66], [s * 300, 59, 64], [s * 520, 62, 74], [s * 558, 60, 96]], 0.65, [0, 0, 2.2], [1.3, 0, 0])
    for (const x of [130, 220, 310]) k.add('nylon', new THREE.TorusGeometry(4.6, 0.7, 8, 24), [s * x, 54.5, x === 130 ? 38 : x === 220 ? 35 : 31], [0, Math.PI / 2, 0])
  }
  // Rear motor runs from the last three pads on the left
  k.cable(motor, [[-20, -32, 75.9], [-33, -30, 80], [-37, -22, 100], [-36, -8, 150], [-34, 4, 205], [-24, 18, 270], [-10, 28, 350], [0, 40, 412]], 1.5, [0, 0, 6.6], [3, 0, 0])
  // Flight controller to radio: 5 V, RX, TX, CTS, RTS, GND
  k.cable(['wireRed', 'wireYellow', 'wireGreen', 'wireBlue', 'wireWhite', 'wireBlack'], [[-6.5, -20.8, 84.4], [-6.5, -19, 92], [0, -12, 108], [6, -7, 135], [3, -9, 158], [0.4, -12.4, 171]], 0.62, [1.25, 0, 0])
  // Flight controller to receiver: RX, TX, 5 V, GND
  k.cable(['wireBlack', 'wireRed', 'wireWhite', 'wireBlue'], [[5, -20.8, 84.4], [4, -18, 91], [-4, -10, 100], [-16, -9.5, 107], [-22, -13.6, 113.4], [-22, -15.6, 116]], 0.6, [1.25, 0, 0], [2.6, 0, 0])
  // Flight controller to speed controller, under the board
  k.cable(['wireRed', 'wireBlack', 'wireYellow', 'wireBlue', 'wireBlue', 'wireBlue', 'wireBlue'], [[9, -22, 81], [15, -23, 89], [13, -29, 90], [2, -31.6, 84]], 0.6, [1.1, 0, 0], [1.2, 0, 0])
  return k.build()
})()

/** Frame and wires. Only drawn when looking inside. */
export const Harness = () => (
  <>
    <Pieces of={tray} />
    <Pieces of={wiring} />
  </>
)
