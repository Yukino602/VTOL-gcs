import * as THREE from 'three'

/** Everything here is drawn on a canvas, so the model needs no downloads at the field. */
function draw(w: number, h: number, paint: (c: CanvasRenderingContext2D) => void, colour = true) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  paint(canvas.getContext('2d')!)
  const t = new THREE.CanvasTexture(canvas)
  if (colour) t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** 2x2 twill, the usual carbon fibre weave. One tile is 8 mm (see metricUV). */
export const carbonTexture = (() => {
  const t = draw(64, 64, (c) => {
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        const over = (x + y) % 4 < 2
        const g = over ? c.createLinearGradient(x * 16, 0, x * 16 + 16, 0) : c.createLinearGradient(0, y * 16, 0, y * 16 + 16)
        const [edge, mid] = over ? ['#30353b', '#4a5058'] : ['#15181b', '#23272c']
        g.addColorStop(0, edge)
        g.addColorStop(0.5, mid)
        g.addColorStop(1, edge)
        c.fillStyle = g
        c.fillRect(x * 16, y * 16, 16, 16)
      }
    }
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
})()

/** Fine grain of painted foam, used as a bump map. */
export const foamTexture = (() => {
  const t = draw(
    128,
    128,
    (c) => {
      const img = c.createImageData(128, 128)
      let seed = 7
      for (let i = 0; i < img.data.length; i += 4) {
        seed = (seed * 16807) % 2147483647
        img.data.fill(110 + (seed % 60), i, i + 3)
        img.data[i + 3] = 255
      }
      c.putImageData(img, 0, 0)
    },
    false,
  )
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(0.25, 0.25)
  return t
})()
