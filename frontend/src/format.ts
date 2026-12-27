import type { Telemetry } from './types'

/** Telemetry radio signal, or null when the reading is missing or old (normal on a USB cable). */
export function radioSignal(data: Telemetry | null): number | null {
  return data && (data.ages.RADIO_STATUS ?? Infinity) < 10 ? data.radio.rssi : null
}

/** Formats a number, or shows a dash when the value hasn't arrived yet. */
export function fmt(value: number | null | undefined, digits = 1): string {
  return value === null || value === undefined || Number.isNaN(value) ? '–' : value.toFixed(digits)
}

/** 125 -> "02:05" */
export function fmtDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const m = Math.floor(s / 60)
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/** Motor signal (1000 to 2000 µs) as 0 to 100 % */
export const outputPct = (pwm: number | null | undefined) => (pwm ? clamp((pwm - 1000) / 10, 0, 100) : null)

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
