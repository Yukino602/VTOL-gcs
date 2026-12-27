import { createContext } from 'react'
import type { ThreeEvent } from '@react-three/fiber'
import type { PartId } from './parts'

export interface Highlight {
  hovered: PartId | null
  selected: PartId | null
  seeInside: boolean
  onHover: (id: PartId | null) => void
  onSelect: (id: PartId) => void
  /** Click on the body itself, not on a part */
  onSkin: () => void
}

export const HighlightContext = createContext<Highlight | null>(null)
/** How strongly the current part is lit up, 0 to 1 */
export const GlowContext = createContext(0)
/** Clicks pass through the see-through shell to the parts inside. */
export const noRaycast = () => null

/** Mouse handling for the shell: solid from outside, so it hides the parts behind it; clear when looking inside. */
export function shellEvents({ seeInside, onSkin }: Highlight) {
  if (seeInside) return { raycast: noRaycast }
  return {
    onPointerOver: (e: ThreeEvent<PointerEvent>) => e.stopPropagation(),
    onClick: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation()
      if (e.delta < 6) onSkin()
    },
  }
}
