import * as THREE from 'three'
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** One slice of the wing: position across the span, leading edge, chord and thickness (metres). */
export interface Station {
  x: number
  lead: number
  chord: number
  thick: number
  y: number
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

// Half wing, centre to tip. 1.5 m span like the team report.
const WING: Station[] = [
  { x: 0, lead: -0.25, chord: 0.56, thick: 0.15, y: 0 },
  { x: 0.1, lead: -0.2, chord: 0.49, thick: 0.14, y: 0 },
  { x: 0.2, lead: -0.14, chord: 0.41, thick: 0.115, y: 0.002 },
  { x: 0.75, lead: 0.05, chord: 0.19, thick: 0.1, y: 0.018 },
]

export function wingAt(x: number): Station {
  const i = Math.max(1, WING.findIndex((s) => s.x >= x))
  const a = WING[i - 1]
  const b = WING[i]
  const t = (x - a.x) / (b.x - a.x)
  return {
    x,
    lead: lerp(a.lead, b.lead, t),
    chord: lerp(a.chord, b.chord, t),
    thick: lerp(a.thick, b.thick, t),
    y: lerp(a.y, b.y, t),
  }
}

/** Half thickness of a symmetric NACA aerofoil at t (0 = front, 1 = back). */
const naca = (t: number, thick: number) =>
  5 * thick * (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t ** 2 + 0.2843 * t ** 3 - 0.1036 * t ** 4)

/** Solid skin through the stations, keeping only the part of the chord from `from` to `to`. */
export function loft(stations: Station[], from: number, to: number): THREE.BufferGeometry {
  const N = 18
  const ts = Array.from({ length: N + 1 }, (_, i) => from + (to - from) * (1 - Math.cos((i / N) * Math.PI)) * 0.5)
  const ring = (s: Station) => {
    const at = (t: number, side: number) => [s.x, s.y + side * naca(t, s.thick) * s.chord, s.lead + t * s.chord]
    return [...ts.map((t) => at(t, 1)), ...[...ts].reverse().map((t) => at(t, -1))]
  }
  const rings = stations.map(ring)
  const count = rings[0].length
  const index: number[] = []
  for (let r = 0; r < rings.length - 1; r++) {
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count
      const a = r * count
      const b = (r + 1) * count
      index.push(a + i, b + i, a + j, a + j, b + i, b + j)
    }
  }
  for (const [r, flip] of [[0, false], [rings.length - 1, true]] as const) {
    for (let i = 1; i < count - 1; i++) {
      const o = r * count
      index.push(...(flip ? [o, o + i + 1, o + i] : [o, o + i, o + i + 1]))
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(rings.flat(2), 3))
  g.setIndex(index)
  return toCreasedNormals(g, 0.6)
}

export const HINGE = 0.75 // elevon hinge, as a fraction of the chord
const ELEVON: [number, number] = [0.3, 0.7]

const span = (a: number, b: number) => [a, ...WING.map((s) => s.x).filter((x) => x > a && x < b), b].map(wingAt)

export const wingGeometry = loft(WING, 0, HINGE)
export const innerEdgeGeometry = loft(span(0, ELEVON[0] - 0.004), HINGE, 1)
export const tipEdgeGeometry = loft(span(ELEVON[1] + 0.004, 0.75), HINGE, 1)

/** Elevon with its origin on the hinge line, plus the axis it turns about. */
const hingePoint = (x: number) => {
  const s = wingAt(x)
  return new THREE.Vector3(x, s.y, s.lead + s.chord * HINGE)
}
export const elevonPivot = hingePoint(ELEVON[0])
export const elevonAxis = hingePoint(ELEVON[1]).sub(elevonPivot).normalize()
export const elevonGeometry = loft(span(...ELEVON), HINGE + 0.012, 1).translate(
  -elevonPivot.x,
  -elevonPivot.y,
  -elevonPivot.z,
)

/** Winglet: a small loft built flat, then stood upright on the wing tip. */
export const wingletGeometry = loft(
  [
    { x: 0, lead: 0.05, chord: 0.19, thick: 0.1, y: 0 },
    { x: 0.13, lead: 0.16, chord: 0.09, thick: 0.09, y: 0 },
  ],
  0,
  1,
)

/** Streamlined body, nose at -z. Radius profile spun around the long axis. */
const BODY: [number, number][] = [
  [-0.64, 0.004],
  [-0.625, 0.026],
  [-0.59, 0.048],
  [-0.52, 0.071],
  [-0.42, 0.088],
  [-0.28, 0.096],
  [-0.08, 0.096],
  [0.12, 0.084],
  [0.28, 0.062],
  [0.42, 0.042],
  [0.56, 0.033],
  [0.62, 0.024],
  [0.635, 0.002],
]
const bodyCurve = new THREE.SplineCurve(BODY.map(([z, r]) => new THREE.Vector2(r, z)))
export const bodyGeometry = new THREE.LatheGeometry(
  bodyCurve.getPoints(80).map((p) => new THREE.Vector2(Math.max(0.001, p.x), p.y)),
  48,
).rotateX(Math.PI / 2)

export const PROP_RADIUS = 0.229 // 18 inch propeller

/** One twisted propeller blade along +x. */
export const bladeGeometry = (() => {
  const g = new THREE.BoxGeometry(PROP_RADIUS - 0.016, 0.003, 0.034, 16, 1, 4)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const t = (p.getX(i) + (PROP_RADIUS - 0.016) / 2) / (PROP_RADIUS - 0.016)
    const width = 0.5 + 1.1 * Math.sin(Math.min(1, t * 1.25 + 0.12) * Math.PI * 0.62) - 0.75 * t ** 5
    const twist = lerp(0.52, 0.14, t)
    const z = p.getZ(i) * width
    const y = p.getY(i)
    p.setXYZ(i, 0.016 + t * (PROP_RADIUS - 0.016), y * Math.cos(twist) - z * Math.sin(twist), y * Math.sin(twist) + z * Math.cos(twist))
  }
  g.computeVertexNormals()
  return g
})()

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
