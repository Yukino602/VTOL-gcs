/** Formats a number, or shows a dash when the value hasn't arrived yet. */
export function fmt(value: number | null | undefined, digits = 1): string {
  return value === null || value === undefined ? '–' : value.toFixed(digits)
}
