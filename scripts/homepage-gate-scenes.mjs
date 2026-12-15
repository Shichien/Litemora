import { gateModels, gateOutput, portalGates, torchBusPower } from '../src/js/landing/portal-circuit.js'

const offsets = { east: [1, 0], north: [0, -1], south: [0, 1], west: [-1, 0] }

function makeGate(kind, input, auxiliary) {
  const output = gateOutput(kind, input, auxiliary)
  const stone = 'minecraft:polished_deepslate'
  const support = 'minecraft:polished_andesite'
  const { width, lever } = gateModels[kind]
  const parts = new Map()
  const dust = new Map()
  const put = (x, y, z, blockState) => parts.set(`${x},${y},${z}`, { position: [x, y, z], blockState })
  const wire = (x, z, power) => dust.set(`${x},${z}`, { x, z, power })
  const inverter = (x, z, lit, mount = support) => {
    put(x, 1, z, mount)
    put(x + 1, 1, z, `minecraft:redstone_wall_torch[facing=east,lit=${lit}]`)
  }

  if (lever)
    put(...lever, `minecraft:lever[face=floor,facing=east,powered=${auxiliary}]`)

  if (kind === 'or') {
    // Isolate the incoming bus while the local lever powers the junction directly.
    put(0, 1, 0, `minecraft:repeater[delay=1,facing=west,locked=false,powered=${input}]`)
    wire(1, 0, output ? 15 : 0)
  }
  else if (kind === 'not') {
    inverter(0, 0, output)
    wire(2, 0, output ? 15 : 0)
  }
  else {
    // Each input runs into its own support so the shared output cannot feed it back.
    inverter(0, 0, !input)
    inverter(0, 2, !auxiliary)
    for (let z = 0; z <= 2; z++)
      wire(2, z, torchBusPower(input, auxiliary, z))
    if (kind === 'and') {
      // The elbow would otherwise point only at the torches, bypassing the final inverter.
      inverter(3, 0, output, 'minecraft:target[power=0]')
      wire(5, 0, output ? 15 : 0)
    }
  }

  for (const { x, z, power } of dust.values()) {
    const links = Object.entries(offsets).map(([side, [dx, dz]]) => {
      const adjacent = parts.get(`${x + dx},1,${z + dz}`)?.blockState
      const connected = dust.has(`${x + dx},${z + dz}`) || !!adjacent
        || (z === 0 && ((x === 0 && side === 'west') || (x === width - 1 && side === 'east')))
      return `${side}=${connected ? 'side' : 'none'}`
    })
    put(x, 1, z, `minecraft:redstone_wire[${[...links, `power=${power}`].sort().join(',')}]`)
  }
  for (const { position: [x, y, z], blockState } of [...parts.values()]) {
    if (y === 1)
      put(x, 0, z, blockState.includes('wall_torch') ? stone : support)
  }
  put(width - 1, 0, 0, `minecraft:redstone_lamp[lit=${output}]`)
  return [...parts.values()]
}

export function homepageGateScenes() {
  return portalGates.flatMap(([, kind]) => [false, true].flatMap(input => (kind === 'not' ? [false] : [false, true]).map(auxiliary => ({
    name: `circuit-${kind}-${Number(input)}${Number(auxiliary)}`,
    width: gateModels[kind].width,
    parts: makeGate(kind, input, auxiliary),
  }))))
}
