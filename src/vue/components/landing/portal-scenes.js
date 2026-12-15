// IsoScene block lists for the portal home page.
// Coordinates are block units, y up. Camera: yaw 45 / pitch -30, so the west (x = min)
// and south (z = max) faces point at the viewer; detail goes on those two walls.

const DUST_OFF = '#4a0d08'
const DUST_ON = '#ff2a10'

function dust(x, y, z, axis = 'x', tex = 'redstone_dust_line0') {
  return { x, y, z, kind: 'plate', tex, rot: axis === 'x' ? 90 : 0, tint: DUST_OFF, tintOn: DUST_ON, power: true }
}

function lamp(x, y, z) {
  return { x, y, z, tex: 'redstone_lamp', texOn: 'redstone_lamp_on', power: true }
}

function plinth(size = 3, tex = 'polished_deepslate') {
  const out = []
  for (let x = 0; x < size; x++) {
    for (let z = 0; z < size; z++) {
      out.push({ x, y: 0, z, tex })
    }
  }
  return out
}

// Small builds for discover cards without a thumbnail. Each has a powered part
// that lights while the card is hovered or focused.
const PLACEHOLDER_BUILDS = [
  // Lamp tower
  () => [
    ...plinth(3, 'deepslate_tiles'),
    { x: 1, y: 1, z: 1, tex: 'deepslate_bricks' },
    lamp(1, 2, 1),
    { x: 1, y: 3, z: 1, tex: 'chiseled_deepslate' },
    dust(0, 1, 1, 'x'),
    { x: 1, y: 1, z: 2, kind: 'plate', tex: 'repeater', texOn: 'repeater_on', rot: 0, power: true },
  ],
  // Piston + observer pair
  () => [
    ...plinth(3),
    { x: 1, y: 1, z: 1, tex: 'piston_side', top: 'piston_top' },
    { x: 1, y: 2, z: 1, tex: 'observer_side', top: 'observer_top' },
    { x: 2, y: 1, z: 1, tex: 'redstone_block', glow: true },
    dust(0, 1, 1, 'x'),
    dust(1, 1, 2, 'z'),
  ],
  // Small hut
  () => [
    ...plinth(3, 'deepslate_tiles'),
    { x: 0, y: 1, z: 0, tex: 'dark_oak_log', top: 'dark_oak_log_top' },
    { x: 1, y: 1, z: 0, tex: 'deepslate_bricks' },
    { x: 0, y: 1, z: 1, tex: 'glass', glass: true },
    { x: 1, y: 1, z: 1, tex: 'deepslate_bricks' },
    { x: 0, y: 2, z: 0, tex: 'deepslate_tiles' },
    { x: 1, y: 2, z: 0, tex: 'deepslate_tiles' },
    { x: 0, y: 2, z: 1, tex: 'deepslate_tiles' },
    lamp(1, 2, 1),
    { x: 2, y: 1, z: 2, kind: 'sprite', tex: 'redstone_torch_off', texOn: 'redstone_torch', power: true },
  ],
  // Target + comparator
  () => [
    ...plinth(3),
    { x: 1, y: 1, z: 0, tex: 'target_side', top: 'target_top' },
    { x: 1, y: 1, z: 1, kind: 'plate', tex: 'comparator', texOn: 'comparator_on', rot: 0, power: true },
    dust(1, 1, 2, 'z'),
    lamp(0, 1, 2),
    { x: 2, y: 1, z: 0, tex: 'copper_block' },
  ],
]

export const PLACEHOLDER_BUILD_COUNT = PLACEHOLDER_BUILDS.length

export function placeholderBuildScene(variant = 0) {
  const index = ((Math.round(Number(variant) || 0) % PLACEHOLDER_BUILDS.length) + PLACEHOLDER_BUILDS.length) % PLACEHOLDER_BUILDS.length
  return PLACEHOLDER_BUILDS[index]()
}
