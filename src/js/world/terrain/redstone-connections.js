import traits from '../../generated/redstone-shape-traits.js'

const DIRECTIONS = [
  ['north', 0, -1, 'south', 32],
  ['east', 1, 0, 'west', 1],
  ['south', 0, 1, 'north', 16],
  ['west', -1, 0, 'east', 2],
]
const isWire = state => state?.name === 'minecraft:redstone_wire'
const missingConnections = state => isWire(state) && DIRECTIONS.every(([name]) => !state.properties[name] || state.properties[name] === 'none')

function shape(state) {
  if (!state)
    return 0
  const entry = traits[state.name.replace('minecraft:', '')]
  if (typeof entry === 'number')
    return entry
  if (!entry)
    throw new Error(`Unknown redstone connection support: ${state.name}`)
  const [keys, defaults, values] = entry
  const signature = keys.map((key, index) => state.properties[key] ?? defaults[index]).join(',')
  if (values[signature] === undefined)
    throw new Error(`Unknown redstone connection support state: ${state.name}[${signature}]`)
  return values[signature]
}

function connects(state, direction, opposite) {
  if (isWire(state))
    return true
  if (!direction || !state)
    return false
  const name = state.name.replace('minecraft:', '')
  if (name === 'repeater')
    return state.properties.facing === direction || state.properties.facing === opposite
  if (name === 'observer')
    return state.properties.facing === direction
  return ['comparator', 'redstone_torch', 'redstone_wall_torch', 'redstone_block', 'lever', 'tripwire_hook', 'detector_rail', 'daylight_detector', 'lectern', 'target', 'trapped_chest', 'sculk_sensor', 'calibrated_sculk_sensor'].includes(name)
    || name.endsWith('_button') || name.endsWith('_pressure_plate') || name.endsWith('lightning_rod')
}

// Vanilla RedStoneWireBlock.getConnectionState/getConnectingSide. Repair only
// missing connections; saved non-dot shapes and genuinely isolated dots stay intact.
export function restoreRedstoneConnections(schematic, service) {
  const regions = Object.values(schematic.regions)
  if (!regions.some(region => Object.values(region.palette).some(missingConnections)))
    return new Set()
  const views = regions.map(region => ({
    region,
    base: service._getRegionWorldBase(region),
    size: Object.fromEntries(Object.entries(region.size).map(([axis, size]) => [axis, Math.abs(size)])),
    indices: service._getDecodedIndices(region),
  }))
  const at = (x, y, z) => {
    for (const { region, base, size, indices } of views) {
      const [dx, dy, dz] = [x - base.x, y - base.y, z - base.z]
      if (dx >= 0 && dy >= 0 && dz >= 0 && dx < size.x && dy < size.y && dz < size.z) {
        const state = region.palette[indices[dx + size.x * (dz + size.z * dy)]]
        if (state && !['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air'].includes(state.name))
          return state
      }
    }
    return null
  }
  const changed = new Set()
  for (const { region, base, size, indices } of views) {
    const variants = new Map()
    let nextIndex = Object.keys(region.palette).length
    for (let index = 0; index < indices.length; index++) {
      const state = region.palette[indices[index]]
      if (!missingConnections(state))
        continue
      const x = base.x + index % size.x
      const z = base.z + Math.floor(index / size.x) % size.z
      const y = base.y + Math.floor(index / (size.x * size.z))
      const aboveOpen = !(shape(at(x, y + 1, z)) & 1)
      const connections = DIRECTIONS.map(([direction, dx, dz, opposite, support]) => {
        const neighbor = at(x + dx, y, z + dz)
        const flags = shape(neighbor)
        const supports = flags >> 1
        if (aboveOpen && ((supports & 8) || neighbor?.name.endsWith('_trapdoor') || neighbor?.name === 'minecraft:hopper') && connects(at(x + dx, y + 1, z + dz)))
          return supports & support ? 'up' : 'side'
        return connects(neighbor, direction, opposite) || (!(flags & 1) && connects(at(x + dx, y - 1, z + dz))) ? 'side' : 'none'
      })
      if (connections.every(connection => connection === 'none'))
        continue
      const nsEmpty = connections[0] === 'none' && connections[2] === 'none'
      const ewEmpty = connections[1] === 'none' && connections[3] === 'none'
      if (nsEmpty) {
        if (connections[1] === 'none')
          connections[1] = 'side'
        if (connections[3] === 'none')
          connections[3] = 'side'
      }
      if (ewEmpty) {
        if (connections[0] === 'none')
          connections[0] = 'side'
        if (connections[2] === 'none')
          connections[2] = 'side'
      }
      const key = `${indices[index]}:${connections.join(',')}`
      if (!variants.has(key)) {
        variants.set(key, nextIndex)
        region.palette[nextIndex++] = { ...state, properties: { ...state.properties, ...Object.fromEntries(DIRECTIONS.map(([name], i) => [name, connections[i]])) } }
      }
      indices[index] = variants.get(key)
      changed.add(region)
    }
    if (changed.has(region))
      region.blockData = service._encodeBlockIndices(indices, nextIndex, region.totalBlocks)
  }
  return changed
}
