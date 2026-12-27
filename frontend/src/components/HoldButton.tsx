import { useEffect, useRef, useState } from 'react'

interface HoldButtonProps {
  label: string
  /** How long the button must be held, in ms */
  holdMs?: number
  onConfirm: () => void
  variant?: 'danger' | 'default'
  disabled?: boolean
  /** Replaces the label, for example while waiting for the aircraft's reply */
  status?: string | null
}

/**
 * A button that only fires after being held down, so dangerous commands
 * (like disarming in the air) can't be triggered by an accidental click.
 * Anything that interrupts the hold cancels it.
 */
export function HoldButton({ label, holdMs = 1500, onConfirm, variant = 'default', disabled = false, status }: HoldButtonProps) {
  const [progress, setProgress] = useState(0)
  const frame = useRef<number | null>(null)

  const stop = () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current)
    frame.current = null
    setProgress(0)
  }

  const start = () => {
    if (disabled || frame.current !== null) return // one hold at a time, or the first could never be cancelled
    const started = performance.now()
    const tick = () => {
      const p = Math.min(1, (performance.now() - started) / holdMs)
      if (p >= 1) {
        stop()
        onConfirm()
      } else {
        setProgress(p)
        frame.current = requestAnimationFrame(tick)
      }
    }
    frame.current = requestAnimationFrame(tick)
  }

  // Cancel when the link drops, the window loses focus or the button goes away
  useEffect(() => {
    if (disabled) stop()
    window.addEventListener('blur', stop)
    return () => {
      window.removeEventListener('blur', stop)
      if (frame.current !== null) cancelAnimationFrame(frame.current)
      frame.current = null
    }
  }, [disabled])

  return (
    <button
      type="button"
      className={`btn btn--hold btn--${variant}`}
      disabled={disabled}
      onPointerDown={(e) => e.isPrimary && e.button === 0 && start()}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && !e.repeat && start()}
      onKeyUp={stop}
      onBlur={stop}
    >
      <span className="btn__fill" style={{ transform: `scaleX(${progress})` }} />
      <ButtonLabel text={label} status={progress > 0 ? 'Keep holding' : status} />
    </button>
  )
}

/** Shows a short status over the label. The label keeps its space, so the buttons never move. */
export function ButtonLabel({ text, status }: { text: string; status?: string | null }) {
  return (
    <span className="btn__label">
      <span style={{ visibility: status ? 'hidden' : undefined }}>{text}</span>
      {status && <span className="btn__status">{status}</span>}
    </span>
  )
}
