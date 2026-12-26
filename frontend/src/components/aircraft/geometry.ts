import * as THREE from 'three'
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/*
 * Shapes of the aircraft, in metres: x right, y up, nose towards -z.
 * From the team report: 1.5 m wingspan, V tail, 18 inch front props, 7 inch rear prop.
 * The body and wing outline is an estimate until there is CAD.
 */

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** Texture coordinates by real size (one tile = 8 mm), so the carbon weave has the same scale everywhere. */
export function metricUV(g: THREE.BufferGeometry) {
  const p = g.attributes.position
  const n = g.attributes.normal
  const uv = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))]
    uv[i * 2] = (x > y && x > z ? p.getZ(i) : p.getX(i)) / 0.008
    uv[i * 2 + 1] = (y >= x && y >= z ? p.getZ(i) : p.getY(i)) / 0.008
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return g
}

/** Joins rings of points into a closed solid. */
function skin(rings: number[][][], crease = 0.6) {
  const count = rings[0].length
  const index: number[] = []
  for (let r = 0; r < rings.length - 1; r++) {
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count
      const a = r * count
      const b = a + count
      index.push(a + i, b + i, a + j, a + j, b + i, b + j)
    }
  }
  const last = (rings.length - 1) * count
  for (let i = 1; i < count - 1; i++) index.push(0, i, i + 1, last, last + i + 1, last + i)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(rings.flat(2), 3))
  g.setIndex(index)
  return metricUV(toCreasedNormals(g, crease))
}

/* --- Wing ---------------------------------------------------------------- */

/** One slice of a wing: position across the span, leading edge, chord, thickness and height. */
interface Station {
  x: number
  lead: number
  chord: number
  thick: number
  y: number
}

// Half wing, centre to tip, with upturned tips
const WING: Station[] = [
  { x: 0, lead: -0.13, chord: 0.36, thick: 0.14, y: 0.05 },
  { x: 0.12, lead: -0.122, chord: 0.345, thick: 0.135, y: 0.05 },
  { x: 0.69, lead: -0.06, chord: 0.235, thick: 0.11, y: 0.066 },
  { x: 0.715, lead: -0.052, chord: 0.215, thick: 0.105, y: 0.071 },
  { x: 0.735, lead: -0.034, chord: 0.18, thick: 0.1, y: 0.085 },
  { x: 0.746, lead: -0.01, chord: 0.135, thick: 0.09, y: 0.105 },
  { x: 0.75, lead: 0.016, chord: 0.085, thick: 0.08, y: 0.124 },
]
const TIP_START = 0.69

export function wingAt(x: number, st = WING): Station {
  const i = Math.max(1, st.findIndex((s) => s.x >= x - 1e-9))
  const [a, b] = [st[i - 1], st[i]]
  const t = (x - a.x) / (b.x - a.x)
  const mix = (k: keyof Station) => lerp(a[k], b[k], t)
  return { x, lead: mix('lead'), chord: mix('chord'), thick: mix('thick'), y: mix('y') }
}

/** Half thickness of a NACA aerofoil at t (0 = front, 1 = back). */
const naca = (t: number, thick: number) =>
  5 * thick * (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t ** 2 + 0.2843 * t ** 3 - 0.1036 * t ** 4)
const camberLine = (t: number, camber: number) => 4 * camber * t * (1 - t)

/** Solid skin through the stations, keeping only the part of the chord from `from` to `to`. */
function loft(stations: Station[], from: number, to: number, camber = 0.028) {
  const N = 20
  const ts = Array.from({ length: N + 1 }, (_, i) => from + (to - from) * (1 - Math.cos((i / N) * Math.PI)) * 0.5)
  return skin(
    stations.map((s) => {
      const at = (t: number, side: number) => [
        s.x,
        s.y + (camberLine(t, camber) + side * naca(t, s.thick)) * s.chord,
        s.lead + t * s.chord,
      ]
      return [...ts.map((t) => at(t, 1)), ...[...ts].reverse().map((t) => at(t, -1))]
    }),
  )
}

const HINGE = 0.75 // elevon hinge, as a fraction of the chord
const ELEVON: [number, number] = [0.47, 0.68]

const span = (a: number, b: number) => [a, ...WING.map((s) => s.x).filter((x) => x > a && x < b), b].map((x) => wingAt(x))

export const wingGeometry = mergeGeometries([
  loft(span(0, TIP_START), 0, HINGE),
  loft(span(0, ELEVON[0] - 0.003), HINGE, 1),
])
export const wingTipGeometry = mergeGeometries([
  loft(span(TIP_START + 0.0015, 0.75), 0, HINGE),
  loft(span(ELEVON[1] + 0.003, 0.75), HINGE, 1),
])

/** Elevon with its origin on the hinge line, plus the axis it turns about. */
const hingePoint = (x: number) => {
  const s = wingAt(x)
  return new THREE.Vector3(x, s.y + camberLine(HINGE, 0.028) * s.chord, s.lead + s.chord * HINGE)
}
export const elevonPivot = hingePoint(ELEVON[0])
export const elevonAxis = hingePoint(ELEVON[1]).sub(elevonPivot).normalize()
export const elevonGeometry = loft(span(...ELEVON), HINGE + 0.012, 1).translate(-elevonPivot.x, -elevonPivot.y, -elevonPivot.z)

/** One half of the V tail, built flat. The rear part is a separate piece with a visible joint. */
const TAIL: Station[] = [
  { x: 0, lead: 0, chord: 0.17, thick: 0.1, y: 0 },
  { x: 0.27, lead: 0.075, chord: 0.1, thick: 0.09, y: 0 },
  { x: 0.29, lead: 0.1, chord: 0.065, thick: 0.08, y: 0 },
]
export const tailGeometry = loft(TAIL, 0, 0.7, 0)
export const tailEdgeGeometry = loft(TAIL, 0.715, 1, 0)

/* --- Body ---------------------------------------------------------------- */

/** Body slices: position along the body, half width, half height, height of the centre. */
type Slice = [z: number, w: number, h: number, y: number]

const BODY: Slice[] = [
  [-0.47, 0.002, 0.002, -0.012],
  [-0.466, 0.017, 0.015, -0.012],
  [-0.45, 0.034, 0.03, -0.011],
  [-0.42, 0.05, 0.045, -0.008],
  [-0.36, 0.067, 0.061, -0.003],
  [-0.27, 0.078, 0.072, 0],
  [-0.1, 0.082, 0.077, 0],
  [0.08, 0.078, 0.074, 0.001],
  [0.2, 0.062, 0.06, 0.008],
  [0.32, 0.043, 0.043, 0.018],
  [0.44, 0.033, 0.033, 0.024],
  [0.6, 0.026, 0.026, 0.028],
  [0.69, 0.018, 0.019, 0.03],
  [0.72, 0.002, 0.002, 0.031],
]

/** Smooth in-between slice. */
function sliceAt(st: Slice[], z: number): Slice {
  const found = st.findIndex((s) => s[0] >= z - 1e-9) // rounding can land just past the end
  const i = found < 0 ? st.length - 1 : Math.max(1, found)
  const [a, b] = [st[i - 1], st[i]]
  const dz = b[0] - a[0]
  const t = (z - a[0]) / dz
  const slope = (j: number, k: 1 | 2 | 3) => {
    if (j === 0 || j === st.length - 1) return (st[i][k] - st[i - 1][k]) / dz
    const l = (st[j][k] - st[j - 1][k]) / (st[j][0] - st[j - 1][0])
    const r = (st[j + 1][k] - st[j][k]) / (st[j + 1][0] - st[j][0])
    return l * r <= 0 ? 0 : (2 * l * r) / (l + r)
  }
  const f = (k: 1 | 2 | 3) => {
    const [t2, t3] = [t * t, t * t * t]
    return (
      (2 * t3 - 3 * t2 + 1) * a[k] + (t3 - 2 * t2 + t) * dz * slope(i - 1, k) + (3 * t2 - 2 * t3) * b[k] + (t3 - t2) * dz * slope(i, k)
    )
  }
  return [z, f(1), f(2), f(3)]
}

/** Solid through the slices, with softly squared-off sides (power 2 is an ellipse, higher is boxier). */
function pod(st: Slice[], from: number, to: number, steps: number, power = 2.4, grow = 0) {
  const M = 56
  const rings = Array.from({ length: steps + 1 }, (_, i) => {
    const s = i / steps
    const [z, w, h, y] = sliceAt(st, lerp(from, to, lerp(s, (1 - Math.cos(s * Math.PI)) / 2, 0.7)))
    return Array.from({ length: M }, (_, j) => {
      const a = (j / M) * Math.PI * 2
      const [c, d] = [Math.cos(a), Math.sin(a)]
      return [
        Math.sign(c) * Math.abs(c) ** (2 / power) * (w + grow),
        y + Math.sign(d) * Math.abs(d) ** (2 / power) * (h + grow),
        z,
      ]
    })
  })
  return skin(rings, 0.9)
}

/** Hollow carbon tube that stiffens each foam wing. Its weave is drawn at true scale. */
export const sparGeometry = metricUV(
  new THREE.LatheGeometry([[0.0058, -0.35], [0.007, -0.35], [0.007, 0.35], [0.0058, 0.35], [0.0058, -0.35]].map((p) => new THREE.Vector2(...p)), 32),
)

export const noseGeometry = pod(BODY, -0.47, -0.361, 22)
export const bodyGeometry = pod(BODY, -0.359, 0.72, 70)
/** Joints where the airframe comes apart to fit its case. */
export const seamGeometry = mergeGeometries([-0.36, -0.15, 0.27].map((z) => pod(BODY, z - 0.0011, z + 0.0011, 1, 2.4, 0.0004)))

/** Pod under the wing that carries the tilting rotor, and the removable payload module. */
export const nacelleGeometry = pod(
  [
    [-0.125, 0.014, 0.014, 0.03],
    [-0.1, 0.021, 0.022, 0.03],
    [-0.02, 0.024, 0.027, 0.034],
    [0.09, 0.016, 0.018, 0.045],
    [0.17, 0.003, 0.004, 0.056],
  ],
  -0.125,
  0.17,
  30,
  2.6,
)
export const payloadGeometry = pod(
  [
    [-0.13, 0.02, 0.008, -0.08],
    [-0.1, 0.045, 0.022, -0.084],
    [0, 0.052, 0.027, -0.086],
    [0.07, 0.045, 0.022, -0.083],
    [0.11, 0.018, 0.008, -0.076],
  ],
  -0.13,
  0.11,
  26,
  3.4,
)

/** Round bar bent through the given points. */
export const bar = (points: [number, number, number][], radius: number, steps = 40) =>
  metricUV(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), steps, radius, 10))

/** Bowed landing leg: from one foot, up through the body, down to the other. */
export const legGeometry = bar(
  [
    [-0.19, -0.232, 0],
    [-0.165, -0.19, 0],
    [-0.1, -0.1, 0],
    [-0.04, -0.066, 0],
    [0.04, -0.066, 0],
    [0.1, -0.1, 0],
    [0.165, -0.19, 0],
    [0.19, -0.232, 0],
  ],
  0.0055,
  70,
)

/* --- Motors and propellers ----------------------------------------------- */

const cyl = (rTop: number, rBottom: number, h: number, y: number, open = false, seg = 48) =>
  new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, open).translate(0, y, 0)
const merge = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)))

/** Outrunner motor of radius r and height h, standing on y = 0. The bell turns, the rest stays still. */
function motorGeometry(r: number, h: number) {
  const face = new THREE.Shape().absarc(0, 0, r * 0.97, 0, Math.PI * 2, false)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    const hole = new THREE.Path()
    const at = (rr: number, da: number): [number, number] => [Math.cos(a + da) * rr * r, Math.sin(a + da) * rr * r]
    hole.moveTo(...at(0.36, -0.12))
    hole.quadraticCurveTo(...at(0.26, 0), ...at(0.36, 0.12))
    hole.lineTo(...at(0.76, 0.2))
    hole.quadraticCurveTo(...at(0.94, 0), ...at(0.76, -0.2))
    hole.closePath()
    face.holes.push(hole)
  }
  const t = h * 0.07
  const top = new THREE.ExtrudeGeometry(face, { depth: t, bevelEnabled: true, bevelSize: r * 0.02, bevelThickness: r * 0.02, bevelSegments: 2, curveSegments: 40 })
    .rotateX(-Math.PI / 2)
    .translate(0, h * 0.8, 0)
  const coils = Array.from({ length: 12 }, (_, i) =>
    new THREE.CapsuleGeometry(r * 0.125, h * 0.4, 4, 8)
      .scale(1, 1, 1.5)
      .translate(0, h * 0.46, r * 0.64)
      .rotateY((i / 12) * Math.PI * 2),
  )
  const feet = Array.from({ length: 4 }, (_, i) =>
    new THREE.CylinderGeometry(r * 0.17, r * 0.17, h * 0.14, 16).translate(r * 0.62, h * 0.07, 0).rotateY((i / 4) * Math.PI * 2),
  )
  return {
    bell: merge([cyl(r, r, h * 0.56, h * 0.53, true), cyl(r * 0.93, r * 0.93, h * 0.56, h * 0.53, true), top, cyl(r * 0.24, r * 0.3, h * 0.08, h * 0.9)]),
    copper: merge(coils),
    base: merge([...feet, cyl(r * 0.8, r * 0.8, h * 0.08, h * 0.17), cyl(r * 0.45, r * 0.45, h * 0.6, h * 0.45)]),
    shaft: cyl(r * 0.095, r * 0.095, h * 0.5, h * 1.08, false, 16),
    nut: cyl(r * 0.15, r * 0.2, h * 0.14, h * 1.24, false, 6),
    hubY: h * 1.08,
  }
}

/** Propeller of radius R with twisted aerofoil blades, turning anticlockwise from above. */
function propGeometry(R: number, blades: number) {
  const shape: [r: number, chord: number, twist: number, thick: number][] = [
    [0.05, 0.075, 34, 0.42],
    [0.12, 0.085, 33, 0.28],
    [0.25, 0.15, 28, 0.15],
    [0.4, 0.165, 21, 0.12],
    [0.6, 0.145, 15, 0.1],
    [0.8, 0.112, 11.5, 0.09],
    [0.93, 0.08, 9.5, 0.09],
    [0.98, 0.05, 9, 0.09],
    [1, 0.016, 9, 0.1],
  ]
  const ts = Array.from({ length: 11 }, (_, i) => (1 - Math.cos((i / 10) * Math.PI)) / 2)
  const blade = skin(
    shape.map(([r, chord, twist, thick]) => {
      const [s, c] = [Math.sin((twist * Math.PI) / 180), Math.cos((twist * Math.PI) / 180)]
      const at = (t: number, side: number) => {
        const z = (t - 0.35) * chord * R
        const y = (camberLine(t, 0.04) + side * naca(t, thick)) * chord * R
        return [r * R, y * c - z * s, y * s + z * c]
      }
      return [...ts.map((t) => at(t, 1)), ...[...ts].reverse().map((t) => at(t, -1))]
    }),
    0.9,
  )
  const hub = metricUV(cyl(R * 0.062, R * 0.062, R * 0.05, 0).toNonIndexed())
  return mergeGeometries([hub, ...Array.from({ length: blades }, (_, i) => blade.clone().rotateY((i / blades) * Math.PI * 2))])
}

/** BG-F5322 (63 x 51.4 mm) with an 18 inch, three-blade prop */
export const FRONT = { motor: motorGeometry(0.0315, 0.0514), prop: propGeometry(0.2286, 3), radius: 0.2286 }
/** BG-F2810 (33.2 x 23 mm) with a 7 inch, three-blade prop */
export const REAR = { motor: motorGeometry(0.0166, 0.023), prop: propGeometry(0.0889, 3), radius: 0.0889 }

/** Compass drawn on a canvas, so it needs no font or image download. */
export function compassTexture(ink: string, accent: string): THREE.CanvasTexture {
  const S = 1024
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = S
  const c = canvas.getContext('2d')!
  c.translate(S / 2, S / 2)
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  const names: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }
  c.strokeStyle = ink
  for (let d = 0; d < 360; d += 5) {
    c.save()
    c.rotate((d * Math.PI) / 180)
    c.globalAlpha = d % 30 === 0 ? 0.9 : 0.4
    c.lineWidth = d % 30 === 0 ? 4 : 2
    c.beginPath()
    c.moveTo(0, -488)
    c.lineTo(0, d % 30 === 0 ? -458 : -474)
    c.stroke()
    if (d % 30 === 0) {
      c.globalAlpha = 1
      c.fillStyle = d === 0 ? accent : ink
      c.font = `600 ${names[d] ? 50 : 32}px Barlow, sans-serif`
      c.translate(0, -422)
      c.rotate(Math.PI) // reads the right way up from outside the ring, where the viewer is
      c.fillText(names[d] ?? String(d), 0, 0)
    }
    c.restore()
  }
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}
