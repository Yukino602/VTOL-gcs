import { useEffect, useRef, useState } from 'react'

const RATE = 8 // same easing as the 3D aircraft
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

/**
 * Telemetry arrives 10 times a second, which looks jerky on its own. This glides to each new
 * value on every screen refresh. Only for things that move: show numbers exactly as received.
 * `wrap` is the full circle for angles, so 179° to -179° takes the short way round.
 */
export function useGlide(target: number | null, wrap?: number): number | null {
  const [shown, setShown] = useState(target)
  const now = useRef(target)

  useEffect(() => {
    let frame = 0
    let last = performance.now()
    const step = (time: number) => {
      const dt = Math.max(time - last, 0) / 1000 // real time, so a slow computer never lags behind
      last = time
      if (target === null || now.current === null || reducedMotion.matches) {
        now.current = target // nothing to glide from
      } else {
        let diff = target - now.current
        if (wrap) diff -= Math.round(diff / wrap) * wrap
        const arrived = Math.abs(diff) < 0.005
        now.current = arrived ? target : now.current + diff * (1 - Math.exp(-dt * RATE))
        if (!arrived) frame = requestAnimationFrame(step)
      }
      setShown(now.current)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [target, wrap])

  return target === null ? null : (shown ?? target)
}
