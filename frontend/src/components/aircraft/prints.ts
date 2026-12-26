import * as THREE from 'three'

/* Everything printed on the electronics: circuit boards, chip markings, labels. Drawn in millimetres. */

type Ctx = CanvasRenderingContext2D

function print(w: number, h: number, perMm: number, paint: (c: Ctx) => void, colour = true) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * perMm)
  canvas.height = Math.round(h * perMm)
  const c = canvas.getContext('2d')!
  c.scale(perMm, perMm)
  paint(c)
  const t = new THREE.CanvasTexture(canvas)
  if (colour) t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 16
  return t
}

function text(c: Ctx, s: string, x: number, y: number, size: number, o: { bold?: boolean; align?: CanvasTextAlign; turn?: number } = {}) {
  c.save()
  c.translate(x, y)
  c.rotate(o.turn ?? 0)
  // Canvas fonts misbehave below 1 px, so draw big and shrink
  c.scale(size / 100, size / 100)
  c.font = `${o.bold ? 700 : 500} 100px Arial, sans-serif`
  c.textAlign = o.align ?? 'center'
  c.textBaseline = 'middle'
  c.fillText(s, 0, 0)
  c.restore()
}

interface Ink { mask: string; copper: string; pad: string; silk: string }
/** Same drawing, three times: what colour it is, then how shiny and metallic each area is. */
const COLOUR: Ink = { mask: '#0c0f12', copper: '#161c21', pad: '#d9b059', silk: '#dfe4e6' }
const SURFACE: Ink = { mask: 'rgb(0,95,0)', copper: 'rgb(0,80,0)', pad: 'rgb(0,72,255)', silk: 'rgb(0,190,0)' }

export interface BoardPrint { map: THREE.Texture; surface: THREE.Texture }
function board(w: number, h: number, perMm: number, paint: (c: Ctx, ink: Ink) => void): BoardPrint {
  const run = (ink: Ink) => (c: Ctx) => {
    c.fillStyle = ink.mask
    c.fillRect(0, 0, w, h)
    c.translate(w / 2, h / 2)
    paint(c, ink)
  }
  return { map: print(w, h, perMm, run(COLOUR)), surface: print(w, h, perMm, run(SURFACE), false) }
}

/** Repeatable "random" numbers, so the board looks the same on every load. */
function dice(seed: number) {
  let s = seed
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

function traces(c: Ctx, ink: Ink, w: number, h: number, count: number, seed: number) {
  const r = dice(seed)
  c.strokeStyle = c.fillStyle = ink.copper
  c.lineWidth = 0.16
  for (let i = 0; i < count; i++) {
    let [x, y] = [(r() - 0.5) * w, (r() - 0.5) * h]
    const flip = r() > 0.5
    const [a, b, d] = [(r() - 0.5) * 9, (r() - 0.5) * 3, (r() - 0.5) * 9]
    // Neighbouring traces run in parallel, with 45 degree corners
    for (let n = 0; n < 3; n++) {
      c.beginPath()
      c.moveTo(x, y)
      if (flip) { c.lineTo(x + a, y); c.lineTo(x + a + b, y + Math.abs(b)); c.lineTo(x + a + b, y + Math.abs(b) + d) }
      else { c.lineTo(x, y + a); c.lineTo(x + Math.abs(b), y + a + b); c.lineTo(x + Math.abs(b) + d, y + a + b) }
      c.stroke()
      c.beginPath()
      c.arc(x, y, 0.24, 0, 7)
      c.fill()
      if (flip) y += 0.4
      else x += 0.4
    }
  }
}

function pad(c: Ctx, ink: Ink, x: number, y: number, w: number, h: number) {
  c.fillStyle = ink.pad
  c.beginPath()
  c.roundRect(x - w / 2, y - h / 2, w, h, 0.25)
  c.fill()
}

function outline(c: Ctx, ink: Ink, x: number, y: number, w: number, h: number) {
  c.strokeStyle = ink.silk
  c.lineWidth = 0.12
  c.strokeRect(x - w / 2, y - h / 2, w, h)
}

function hole(c: Ctx, ink: Ink, x: number, y: number, r: number) {
  c.fillStyle = ink.pad
  c.beginPath()
  c.arc(x, y, r, 0, 7)
  c.fill()
}

export type Small = ['ceramic' | 'epoxy', number, number, 'x' | 'z', number]

/** Small parts on the flight controller: kind, x, z, direction, length. */
export const FC_SMALL: Small[] = [
  ...[-6.6, -4.8, -3, 3, 4.8].map((z): Small => ['ceramic', -8.3, z, 'x', 1.3]),
  ...[-5, -3.2, -1.4].map((x): Small => ['epoxy', x, 8.4, 'z', 1.2]),
  ...[1, 2.8, 4.6].map((x): Small => ['ceramic', x, 8.4, 'z', 1.2]),
  ...[-5.4, -3.8, 6.4].map((x): Small => ['ceramic', x, -8.6, 'z', 1.3]),
  ['ceramic', 9.2, 4.4, 'x', 2], ['ceramic', 9.2, 6.4, 'x', 2], ['epoxy', 9.4, -8.4, 'x', 1.3], ['epoxy', 9.4, -7, 'x', 1.3],
  ['ceramic', -11, 8.6, 'z', 2], ['epoxy', -10.9, -8.8, 'z', 1.3],
]
const EDGE = Array.from({ length: 10 }, (_, i) => (i - 4.5) * 2.2)

/** Our STM32G474 board. The layout is illustrative: swap in the real one once the board file is ready. */
export const flightBoard = board(36, 36, 42, (c, ink) => {
  traces(c, ink, 32, 32, 60, 11)
  for (const p of EDGE) {
    pad(c, ink, p, -16.7, 1.55, 2.1)
    pad(c, ink, -16.7, p, 2.1, 1.55)
    pad(c, ink, 16.7, p, 2.1, 1.55)
  }
  for (const x of [-15.25, 15.25]) for (const y of [-15.25, 15.25]) hole(c, ink, x, y, 2.7)
  c.fillStyle = ink.silk
  EDGE.forEach((p, i) => {
    text(c, i % 5 === 0 ? 'GND' : i % 5 === 1 ? '5V' : `P${i}`, p, -14.8, 0.95, { bold: true })
    text(c, i % 5 === 0 ? 'GND' : `L${i}`, -14.7, p, 0.95, { bold: true, turn: -Math.PI / 2 })
    text(c, i % 5 === 0 ? 'GND' : `R${i}`, 14.7, p, 0.95, { bold: true, turn: Math.PI / 2 })
  })
  text(c, 'TRI-VTOL FC', 0.4, 10.6, 1.5, { bold: true })
  c.beginPath() // arrow to the nose
  c.moveTo(0, -13.4)
  c.lineTo(1.2, -11.4)
  c.lineTo(-1.2, -11.4)
  c.fill()
  outline(c, ink, 0, 0, 12.6, 12.6)
  outline(c, ink, 10.6, -2.2, 3.8, 3.4)
  FC_SMALL.forEach(([, x, y, along, l]) => outline(c, ink, x, y, along === 'x' ? l + 0.6 : l * 0.52 + 0.5, along === 'z' ? l + 0.6 : l * 0.52 + 0.5))
})

export const ESC_PADS = [-16.5, -9.9, -3.3, 3.3, 9.9, 16.5]
export const escBoard = board(45.5, 43, 32, (c, ink) => {
  traces(c, ink, 26, 38, 40, 23)
  for (const y of ESC_PADS) for (const s of [-1, 1]) pad(c, ink, s * 20, y, 5.4, 4.9)
  for (const x of [-6, 6]) pad(c, ink, x, -18.8, 7.4, 5)
  for (const x of [-15.25, 15.25]) for (const y of [-15.25, 15.25]) hole(c, ink, x, y, 3)
  c.fillStyle = ink.silk
  text(c, '−', -0.9, -18.4, 3, { bold: true })
  text(c, '+', 0.9, -18.4, 3, { bold: true })
})

export const XR1_SMALL: Small[] = [
  ...[-3.4, -2.2, -1, 0.2, 1.4].map((z): Small => ['ceramic', -5.1, z, 'x', 1.1]),
  ['ceramic', 4.6, -2.6, 'x', 1], ['epoxy', 4.6, -1.5, 'x', 1], ['ceramic', -3, 5.6, 'x', 1], ['epoxy', -1.2, 5.6, 'x', 1],
  ['ceramic', 0.7, 5.6, 'x', 1], ['ceramic', -4, -5.4, 'z', 1], ['epoxy', 1.8, -2.4, 'x', 1],
]
export const XR1_PADS = [-3.9, -1.3, 1.3, 3.9]
/** RadioMaster XR1, laid out from the maker's product photo. */
export const receiverBoard = board(13, 20, 70, (c, ink) => {
  traces(c, ink, 11, 17, 26, 5)
  XR1_PADS.forEach((x) => pad(c, ink, x, 9, 1.9, 2.2))
  c.fillStyle = ink.silk
  ;['RX', 'TX', '5V', '−'].forEach((s, i) => text(c, s, XR1_PADS[i], 7.1, 1.35, { bold: true }))
  c.strokeStyle = ink.silk
  c.lineWidth = 0.14
  c.beginPath()
  c.arc(3.9, 7.1, 0.75, 0, 7)
  c.stroke()
  outline(c, ink, -0.2, 1.7, 6.2, 6.2)
  outline(c, ink, 2.6, -5.4, 4, 4)
  outline(c, ink, -4, -8.2, 3.4, 3.2)
  XR1_SMALL.forEach(([, x, y, along, l]) => outline(c, ink, x, y, along === 'x' ? l + 0.5 : l * 0.52 + 0.45, along === 'z' ? l + 0.5 : l * 0.52 + 0.45))
})

/** Laser-etched marking on a chip. The first corner has the pin 1 dot. */
export const chipMark = (size: number, lines: string[]) =>
  print(size, size, 60, (c) => {
    c.fillStyle = 'rgba(190,198,204,0.62)'
    lines.forEach((l, i) => text(c, l, size / 2, size * (0.36 + i * 0.17), size * 0.115))
    c.beginPath()
    c.arc(size * 0.13, size * 0.87, size * 0.045, 0, 7)
    c.fill()
  })

/** White print on the Holybro radio, read with the antenna on the left like the product photo. */
export const radioPrint = print(50, 25, 36, (c) => {
  c.fillStyle = c.strokeStyle = '#e9edef'
  c.lineWidth = 0.75
  c.lineJoin = 'round'
  c.beginPath()
  c.moveTo(4, 4.6)
  c.lineTo(8.4, 4.6)
  c.lineTo(6.2, 8.3)
  c.closePath()
  c.stroke()
  text(c, 'Holybro', 9.6, 6.1, 3.3, { bold: true, align: 'left' })
  text(c, 'TELEMETRY RADIO', 4, 13.6, 2.7, { align: 'left' })
  text(c, '915 MHz', 4, 17.4, 2.4, { align: 'left' })
  ;['5V', 'RX', 'TX', 'CTS', 'RTS', 'GND'].forEach((s, i) => text(c, s, 44.6, 4 + i * 1.7, 1.15, { align: 'left' }))
  text(c, 'USB', 44.6, 19.5, 1.3, { align: 'left' })
})

export const antennaPrint = print(29, 80, 16, (c) => {
  c.fillStyle = '#4d9fc4'
  text(c, 'Holybro', 14.5, 34, 6, { bold: true, turn: -Math.PI / 2 })
  c.fillStyle = '#e4e8ea'
  text(c, '915 MHz', 14.5, 68, 3, { bold: true, turn: -Math.PI / 2 })
})

/** Shrink wrap of a 6S pack, unrolled: bottom, left side, top, right side, bottom. Not a real brand. */
export const PACK = { length: 166, w: 68, h: 56, around: 236 }
export const packPrint = print(PACK.length, PACK.around, 9, (c) => {
  const { length, around } = PACK
  c.fillStyle = '#14171a'
  c.fillRect(0, 0, length, around)
  const face = (from: number, depth: number, big: boolean) => {
    c.save()
    c.translate(0, from)
    c.fillStyle = '#1d4a73'
    c.beginPath()
    c.moveTo(0, 4)
    c.lineTo(64, 4)
    c.lineTo(48, depth - 4)
    c.lineTo(0, depth - 4)
    c.fill()
    c.fillStyle = '#c4ccd2'
    c.beginPath()
    c.moveTo(66.5, 4)
    c.lineTo(68.5, 4)
    c.lineTo(52.5, depth - 4)
    c.lineTo(50.5, depth - 4)
    c.fill()
    c.fillStyle = '#eef2f4'
    // Text stays clear of the two straps, and of the balance plug on top
    text(c, '6S', 7, depth * (big ? 0.56 : 0.36), 20, { bold: true, align: 'left' })
    text(c, 'LiPo', 7, depth * (big ? 0.82 : 0.7), 9, { align: 'left' })
    text(c, '10 000', 70, depth * 0.27, 13, { bold: true, align: 'left' })
    text(c, 'mAh', 70, depth * 0.45, 7, { align: 'left' })
    text(c, '222 Wh', 70, depth * 0.6, 5, { align: 'left' })
    text(c, '22.2 V', 135, depth * 0.36, 7.5, { bold: true, align: 'left' })
    if (big) {
      c.fillStyle = '#e0a92e'
      c.beginPath()
      c.moveTo(74, 48)
      c.lineTo(78.5, 56)
      c.lineTo(69.5, 56)
      c.fill()
      c.fillStyle = '#14171a'
      text(c, '!', 74, 53, 5.6, { bold: true })
      c.fillStyle = '#98a3ab'
      ;['Use a LiPo balance charger.', 'Never leave it charging alone.', 'Keep below 60 °C.'].forEach((l, i) => text(c, l, 81, 48.6 + i * 3.2, 2.2, { align: 'left' }))
    }
    c.restore()
  }
  face(84, 68, true)
  face(156, 48, false)
  c.save() // the left side is read from the other side of the aircraft
  c.translate(length, 80)
  c.rotate(Math.PI)
  face(0, 48, false)
  c.restore()
  // Creases where the wrap shrank around the ends
  const r = dice(3)
  for (let i = 0; i < 260; i++) {
    const left = i % 2 === 0
    const [y, l] = [r() * around, 2 + r() * 6]
    c.strokeStyle = r() > 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.4)'
    c.lineWidth = 0.2 + r() * 0.4
    c.beginPath()
    c.moveTo(left ? 0 : length, y)
    c.lineTo(left ? l : length - l, y + (r() - 0.5) * 3)
    c.stroke()
  }
})

/** Woven nylon, used as a bump map on the battery straps. */
export const weave = (() => {
  const t = print(4, 4, 16, (c) => {
    c.fillStyle = '#333'
    c.fillRect(0, 0, 4, 4)
    for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) {
      c.fillStyle = (x + y) % 2 ? '#ddd' : '#888'
      c.fillRect(x + 0.08, y + 0.08, 0.84, 0.84)
    }
  }, false)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(0.4, 0.4) // the strap is measured in millimetres
  return t
})()
