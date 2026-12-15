export const portalGates = [
  ['manifesto', 'and', false],
  ['features', 'or', false],
  ['create', 'not', false],
  ['discover', 'nand', true],
]

export const gateModels = {
  and: { width: 6, lever: [0, 2, 2] },
  or: { width: 2, lever: [1, 1, -1] },
  not: { width: 3 },
  nand: { width: 3, lever: [0, 2, 2] },
}

// With two side torches, each end of the joining wire can feed the other.
export function torchBusPower(input, auxiliary, z) {
  return Math.max(input ? 0 : 15 - z, auxiliary ? 0 : 15 - (2 - z))
}

// AND is NOR of the two inverted inputs; NAND inverts AND's output.
const evaluate = {
  and: (a, b) => a && b,
  or: (a, b) => a || b,
  not: a => !a,
  nand: (a, b) => !(a && b),
}

export function gateOutput(kind, input, auxiliary) {
  return evaluate[kind](input, auxiliary)
}

export function tracePortalCircuit(source, switches) {
  let input = source
  const stations = portalGates.map(([name, kind], index) => {
    const auxiliary = switches[name] ?? false
    const powered = gateOutput(kind, input, auxiliary)
    const station = { kind, input, auxiliary, powered, reverse: index % 2 === 1 }
    input = powered
    return [name, station]
  })
  return { ...Object.fromEntries(stations), footer: { powered: input } }
}
