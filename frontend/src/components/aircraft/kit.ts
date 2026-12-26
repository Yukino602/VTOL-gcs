import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { FinishName } from './Finish'
import { metricUV } from './geometry'
import type { Vec3 } from './parts'

export type KitParts = [FinishName, THREE.BufferGeometry][]

/**
 * Builds one component out of many small pieces, measured in millimetres like a datasheet.
 * Pieces with the same finish are joined, so a board with 500 pieces is still quick to draw.
 */
export class Kit {
  private bins = new Map<FinishName, THREE.BufferGeometry[]>()

  add(of: FinishName, geometry: THREE.BufferGeometry, at: Vec3 = [0, 0, 0], turn: Vec3 = [0, 0, 0]) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name)
    g.clearGroups()
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)).setPosition(...at))
    this.bins.set(of, [...(this.bins.get(of) ?? []), g])
    return this
  }

  /** Box, with softened edges when `soft` is given. Real parts never have perfectly sharp edges. */
  box(of: FinishName, size: Vec3, at?: Vec3, soft = 0, turn?: Vec3) {
    return this.add(of, soft ? new RoundedBoxGeometry(...size, 2, soft) : new THREE.BoxGeometry(...size), at, turn)
  }

  cylinder(of: FinishName, r: number, length: number, at: Vec3, axis: 'x' | 'y' | 'z' = 'y', sides = 24, r2 = r) {
    const turn: Vec3 = axis === 'x' ? [0, 0, Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0]
    return this.add(of, new THREE.CylinderGeometry(r, r2, length, sides), at, turn)
  }

  /** Round part from its outline: [radius, height] from bottom to top. */
  turned(of: FinishName, outline: [number, number][], at: Vec3, turn?: Vec3, sides = 28) {
    return this.add(of, new THREE.LatheGeometry(outline.map((p) => new THREE.Vector2(...p)), sides), at, turn)
  }

  wire(of: FinishName, points: Vec3[], r: number) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'centripetal')
    const steps = Math.min(140, Math.max(16, Math.round(curve.getLength() / Math.max(1.2, r * 1.4))))
    return this.add(of, new THREE.TubeGeometry(curve, steps, r, 10))
  }

  /** Wires that leave a connector side by side, then gather into a loose bundle. */
  cable(colours: FinishName[], path: Vec3[], r: number, from: Vec3, to: Vec3 = from) {
    const middle = (colours.length - 1) / 2
    colours.forEach((of, i) => {
      const s = i - middle
      const points = path.map((p, j): Vec3 => {
        const side = j === 0 ? from : j === path.length - 1 ? to : null
        if (side) return [p[0] + side[0] * s, p[1] + side[1] * s, p[2] + side[2] * s]
        const a = i * 2.4 + j * 0.5
        const spread = r * 1.15 * Math.sqrt(i + 0.6)
        return [p[0] + Math.cos(a) * spread, p[1] + Math.sin(a) * spread, p[2] + Math.sin(a * 1.7) * spread * 0.6]
      })
      this.wire(of, points, r)
    })
    return this
  }

  /* --- Things soldered on circuit boards. `y` is the board surface. --- */

  /** Flat chip with gull-wing legs on all four sides. */
  qfp(x: number, y: number, z: number, size: number, legs: number, pitch: number) {
    this.box('epoxy', [size, 1.3, size], [x, y + 0.85, z], 0.18)
    for (let i = 0; i < legs; i++) {
      const p = (i - (legs - 1) / 2) * pitch
      const e = size / 2
      for (const s of [-1, 1]) {
        for (const [across, w, h, l] of [[0.2, 0.22, 0.14, 0.5], [0.48, 0.22, 0.75, 0.12], [0.75, 0.22, 0.12, 0.6]] as const) {
          const up = y + (across === 0.2 ? 0.8 : across === 0.48 ? 0.45 : 0.08)
          this.box('solder', [w, h, l], [x + p, up, z + s * (e + across)])
          this.box('solder', [l, h, w], [x + s * (e + across), up, z + p])
        }
      }
    }
    return this
  }

  /** Flat chip with contacts underneath: only a sliver of metal shows at the edge. */
  qfn(x: number, y: number, z: number, w: number, d = w, pitch = 0.5) {
    this.box('epoxy', [w, 0.75, d], [x, y + 0.42, z], 0.06)
    const [nx, nz] = [Math.floor((w - 0.8) / pitch), Math.floor((d - 0.8) / pitch)]
    for (const s of [-1, 1]) {
      for (let i = 0; i <= nx; i++) this.box('solder', [pitch * 0.5, 0.2, 0.3], [x + (i - nx / 2) * pitch, y + 0.1, z + s * (d / 2 + 0.06)])
      for (let i = 0; i <= nz; i++) this.box('solder', [0.3, 0.2, pitch * 0.5], [x + s * (w / 2 + 0.06), y + 0.1, z + (i - nz / 2) * pitch])
    }
    return this
  }

  /** Tiny capacitor or resistor with silver ends. */
  smd(of: 'ceramic' | 'epoxy', x: number, y: number, z: number, along: 'x' | 'z', length = 1.6) {
    const [w, h] = [length * 0.52, of === 'ceramic' ? length * 0.48 : length * 0.26]
    const size = (l: number, extra = 0): Vec3 => (along === 'x' ? [l, h + extra, w + extra] : [w + extra, h + extra, l])
    this.box(of, size(length * 0.62), [x, y + h / 2 + 0.05, z])
    for (const s of [-1, 1]) {
      const d = s * length * 0.39
      this.box('solder', size(length * 0.24, 0.04), [x + (along === 'x' ? d : 0), y + h / 2 + 0.05, z + (along === 'z' ? d : 0)], 0.05)
    }
    return this
  }

  /** JST-GH socket with its plug in. `out` is the direction the wires leave: 1 is +z, -1 is -z. */
  socket(x: number, y: number, z: number, pins: number, out: 1 | -1) {
    const w = pins * 1.25 + 1.6
    this.box('cream', [w, 3.9, 4], [x, y + 1.95, z], 0.2)
    this.box('epoxy', [w - 1.1, 2.7, 0.1], [x, y + 2, z + out * 2])
    this.box('white', [w - 1.4, 2.4, 1.6], [x, y + 2, z + out * 2.7], 0.15)
    for (let i = 0; i < pins; i++) {
      const px = x + (i - (pins - 1) / 2) * 1.25
      this.box('epoxy', [0.6, 0.9, 0.06], [px, y + 2.1, z + out * 3.5])
      this.box('solder', [0.3, 0.14, 1], [px, y + 0.1, z - out * 2.3])
    }
    for (const s of [-1, 1]) this.box('solder', [0.8, 0.5, 1.8], [x + s * (w / 2 + 0.1), y + 0.25, z + out * 0.4])
    return this
  }

  /** Finished component in metres. */
  build(): KitParts {
    return [...this.bins].map(([of, pieces]) => {
      const g = mergeGeometries(pieces).scale(0.001, 0.001, 0.001)
      return [of, of === 'carbonPlate' ? metricUV(g) : g]
    })
  }
}

/** Outline of a rounded or clipped rectangle, with optional screw holes. */
export function plate(w: number, d: number, corner: number, holes: [number, number, number][] = []) {
  const [x, y] = [w / 2, d / 2]
  const s = new THREE.Shape()
  s.moveTo(-x + corner, -y)
  s.lineTo(x - corner, -y).quadraticCurveTo(x, -y, x, -y + corner)
  s.lineTo(x, y - corner).quadraticCurveTo(x, y, x - corner, y)
  s.lineTo(-x + corner, y).quadraticCurveTo(-x, y, -x, y - corner)
  s.lineTo(-x, -y + corner).quadraticCurveTo(-x, -y, -x + corner, -y)
  for (const [hx, hy, r] of holes) {
    const h = new THREE.Path()
    h.absarc(hx, hy, r, 0, Math.PI * 2, true)
    s.holes.push(h)
  }
  return s
}

/** Flat sheet lying down, its top at y = 0. */
export const sheet = (shape: THREE.Shape, thick: number) =>
  new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 14 }).rotateX(-Math.PI / 2).translate(0, -thick, 0)

/** Printed top face of a board, in metres. The picture covers the whole w x d rectangle. */
export function boardFace(shape: THREE.Shape, w: number, d: number) {
  const g = new THREE.ShapeGeometry(shape, 14)
  const p = g.attributes.position
  const uv = g.attributes.uv
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / d + 0.5)
  return g.rotateX(-Math.PI / 2).scale(0.001, 0.001, 0.001)
}
