import { createContext } from 'react'
import type { PartId } from './parts'

export interface Highlight {
  hovered: PartId | null
  selected: PartId | null
  seeInside: boolean
  onHover: (id: PartId | null) => void
  onSelect: (id: PartId) => void
}

export const HighlightContext = createContext<Highlight | null>(null)
/** How strongly the current part is lit up, 0 to 1 */
export const GlowContext = createContext(0)
/** Clicks pass through the see-through shell to the parts inside. */
export const noRaycast = () => null
