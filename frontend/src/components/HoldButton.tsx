import { useRef, useState } from 'react'

interface HoldButtonProps {
  label: string
  /** How long the button must be held, in ms */
  holdMs?: number
  onConfirm: () => void
  variant?: 'danger' | 'default'
  disabled?: boolean
}

/**
 * A button that only fires after being held down, so dangerous commands
 * (like disarming in the air) can't be triggered by an accidental click.
 */
export function HoldButton({ label, holdMs = 1500, onConfirm, variant = 'default', disabled }: HoldButtonProps) {
  const [progress, setProgress] = useState(0)
  const frame = useRef<number | null>(null)
  const started = useRef(0)

  const stop = () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current)
    frame.current = null
    setProgress(0)
  }

  const tick = () => {
    const p = Math.min(1, (performance.now() - started.current) / holdMs)
    setProgress(p)
    if (p >= 1) {
      stop()
      onConfirm()
    } else {
      frame.current = requestAnimationFrame(tick)
    }
  }

  const start = () => {
    if (disabled) return
    started.current = performance.now()
    frame.current = requestAnimationFrame(tick)
  }

  return (
    <button
      type="button"
      className={`btn btn--hold btn--${variant}`}
      disabled={disabled}
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && !e.repeat && start()}
      onKeyUp={stop}
    >
      <span className="btn__fill" style={{ transform: `scaleX(${progress})` }} />
      <span className="btn__label">{progress > 0 ? 'Keep holding…' : label}</span>
    </button>
  )
}
