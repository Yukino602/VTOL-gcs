import { useContext, type ReactNode } from 'react'
import type { ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { GlowContext, HighlightContext } from './highlight'
import type { PartId } from './parts'
import { weave } from './prints'
import { carbonTexture, foamTexture } from './textures'

const FINISH = {
  paint: { color: '#e9ecee', roughness: 0.5, bumpMap: foamTexture, bumpScale: 0.12, clearcoat: 0.25, clearcoatRoughness: 0.5 },
  charcoal: { color: '#30373e', roughness: 0.55, bumpMap: foamTexture, bumpScale: 0.12, clearcoat: 0.2, clearcoatRoughness: 0.5 },
  carbon: { color: '#ffffff', map: carbonTexture, roughness: 0.45, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.16 },
  anodised: { color: '#1b1e22', roughness: 0.34, metalness: 0.75 },
  plastic: { color: '#1f2327', roughness: 0.62 },
  steel: { color: '#b9c0c7', roughness: 0.25, metalness: 1 },
  copper: { color: '#c0632c', roughness: 0.35, metalness: 0.85 },
  gold: { color: '#d6a944', roughness: 0.3, metalness: 1 },
  silicone: { color: '#c4231c', roughness: 0.62 },
  /* Electronics */
  epoxy: { color: '#15171a', roughness: 0.58 },
  solder: { color: '#cfd3d6', roughness: 0.3, metalness: 1 },
  fr4: { color: '#4d4a30', roughness: 0.7 },
  ceramic: { color: '#a07a52', roughness: 0.5 },
  cream: { color: '#dcd6c4', roughness: 0.55 },
  led: { color: '#e9f6ef', roughness: 0.25 },
  case: { color: '#191b1e', roughness: 0.5, bumpMap: foamTexture, bumpScale: 0.05 },
  nylon: { color: '#1a1c1f', roughness: 0.45 },
  strap: { color: '#1c1e21', roughness: 0.95, bumpMap: weave, bumpScale: 1.2, sheen: 0.6, sheenRoughness: 0.6, sheenColor: '#4a5056' },
  shrink: { color: '#ffffff', roughness: 0.34, clearcoat: 0.7, clearcoatRoughness: 0.22 },
  tape: { color: '#3b4046', roughness: 0.95 },
  carbonPlate: { color: '#a9adb1', map: carbonTexture, roughness: 0.55, metalness: 0.1, clearcoat: 0.35, clearcoatRoughness: 0.4 },
  anodisedRed: { color: '#a3201c', roughness: 0.3, metalness: 0.8 },
  connector: { color: '#e8b21e', roughness: 0.42 },
  white: { color: '#e9e8e2', roughness: 0.5 },
  wireRed: { color: '#b81a16', roughness: 0.48 },
  wireBlack: { color: '#17191b', roughness: 0.48 },
  wireBlue: { color: '#2f62b5', roughness: 0.48 },
  wireYellow: { color: '#d9b32a', roughness: 0.48 },
  wireGreen: { color: '#2c8a4b', roughness: 0.48 },
  wireWhite: { color: '#dddcd6', roughness: 0.48 },
  wireOrange: { color: '#b85a1c', roughness: 0.48 },
  wireBrown: { color: '#5c3821', roughness: 0.48 },
  glass: { color: '#0a1016', roughness: 0.05, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.02 },
  seam: { color: '#7f8a93', roughness: 0.9 },
} as const
export type FinishName = keyof typeof FINISH

/** Looking inside, the skin fades to a thin outline: clear where you look straight through it. */
function xray(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <opaque_fragment>',
    `float edge = 1.0 - abs(dot(normalize(vViewPosition), normal));
     diffuseColor.a = 0.015 + 0.4 * edge * edge * edge;
     #include <opaque_fragment>`,
  )
}

/** Surface of a mesh. `shell` surfaces turn see-through when looking inside. */
export function Finish({ of, shell = false, map }: { of: FinishName; shell?: boolean; map?: THREE.Texture }) {
  const glow = useContext(GlowContext)
  const { seeInside } = useContext(HighlightContext)!
  const ghost = shell && seeInside
  return (
    <meshPhysicalMaterial
      key={ghost ? 'ghost' : 'solid'}
      {...FINISH[of]}
      {...(map && { map })}
      {...(ghost && { onBeforeCompile: xray, customProgramCacheKey: () => 'xray', clearcoat: 0 })}
      emissive="#17a896"
      emissiveIntensity={glow}
      side={THREE.DoubleSide}
      transparent={ghost}
      depthWrite={!ghost}
    />
  )
}

/** Groups the meshes of one clickable part: hover and selection light it up. */
export function Part({ id, children }: { id: PartId; children: ReactNode }) {
  const h = useContext(HighlightContext)!
  // No tint once selected: the marker already shows which part it is, and it should keep its real colours
  const glow = h.hovered === id && h.selected !== id ? 0.1 : 0
  return (
    <group
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation()
        if (e.delta < 6) h.onSelect(id) // a drag is a camera move, not a click
      }}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation()
        h.onHover(id)
      }}
      onPointerOut={() => h.onHover(null)}
    >
      <GlowContext.Provider value={glow}>{children}</GlowContext.Provider>
    </group>
  )
}
