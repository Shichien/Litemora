import fs from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { writeUncompressed } from 'prismarine-nbt'
import { stringify } from 'smol-toml'

const out = process.argv[2] || `${process.cwd()}/output/zero-tick-doors/falling-fix`
await fs.mkdir(out, { recursive: true })
const blocks = []
const probes = []
const actions = []
const cases = []
const colors = [
  'white',
  'orange',
  'magenta',
  'light_blue',
  'yellow',
  'lime',
  'pink',
  'gray',
  'light_gray',
  'cyan',
  'purple',
  'blue',
  'brown',
  'green',
  'red',
  'black',
]
const names = [
  'sand',
  'red_sand',
  'gravel',
  ...colors.map(c => `${c}_concrete_powder`),
  'anvil',
  'chipped_anvil',
  'damaged_anvil',
  'dragon_egg',
  'suspicious_sand',
  'suspicious_gravel',
  'scaffolding',
  'white_concrete_powder',
  'sand',
  'sand',
  'sand',
  'sand',
  'scaffolding',
  'pointed_dripstone',
  'pointed_dripstone',
  'pointed_dripstone',
]
for (const [i, name] of names.entries()) {
  const x = 2 + (i % 6) * 5
  const z = 2 + Math.floor(i / 6) * 5
  let state = `minecraft:${name}`
  if (name.includes('anvil'))
    state += '[facing=north]'
  if (name === 'pointed_dripstone')
    state += `[thickness=tip,vertical_direction=${i === 33 ? 'up' : 'down'},waterlogged=false]`
  if (name.startsWith('suspicious'))
    state += '[dusted=0]'
  if (name === 'scaffolding')
    state += '[bottom=false,distance=0,waterlogged=false]'
  blocks.push([x, 0, z, 'minecraft:stone'], [x, 4, z, 'minecraft:stone'], [x, 5, z, state])
  actions.push({ tick: 13, type: 'break_block', pos: { x, y: 4, z } })
  if (name.includes('anvil')) {
    blocks[blocks.length - 2][1] = 24
    blocks[blocks.length - 1][1] = 25
    actions.at(-1).pos.y = 24
  }
  if (i === 32 || i === 34) {
    blocks.splice(blocks.length - 2, 1)
    blocks.push([x, i === 34 ? 7 : 6, z, 'minecraft:stone'])
    actions.at(-1).pos.y = i === 34 ? 7 : 6
    if (i === 34) {
      blocks.push([
        x,
        6,
        z,
        'minecraft:pointed_dripstone[thickness=frustum,vertical_direction=down,waterlogged=false]',
      ])
    }
  }
  if (i === 26)
    blocks.push([x, 1, z, 'minecraft:water[level=0]'])
  if (i === 27)
    blocks.push([x, 1, z, 'minecraft:stone_slab[type=bottom,waterlogged=false]'])
  if (i === 28)
    blocks.push([x, 1, z, 'minecraft:torch'])
  if (i === 29)
    blocks.push([x, 6, z, 'minecraft:sand'])
  if (i === 30)
    blocks.push([x, 1, z, 'minecraft:water[level=0]'])
  if (i === 31) {
    actions.push({
      tick: 13,
      type: 'set_block',
      pos: { x, y: 5, z },
      name: 'minecraft:scaffolding',
      properties: { bottom: 'true', distance: '7', waterlogged: 'false' },
    })
  }
  for (let y = 0; y <= 27; y++)
    probes.push({ name: [x, y, z].join(','), type: 'block_state', pos: { x, y, z } })
  cases.push({ name, i, x, z })
}
const palette = []
const idx = new Map()
const list = (type, value) => ({ type: 'list', value: { type, value } })
const encoded = blocks.map(([x, y, z, s]) => {
  if (!idx.has(s)) {
    idx.set(s, palette.length)
    const [name, raw] = s.split('[')
    const p = { Name: { type: 'string', value: name } }
    if (raw) {
      p.Properties = {
        type: 'compound',
        value: Object.fromEntries(
          raw
            .slice(0, -1)
            .split(',')
            .map((kv) => {
              const [k, v] = kv.split('=')
              return [k, { type: 'string', value: v }]
            }),
        ),
      }
    }
    palette.push(p)
  }
  return { pos: list('int', [x, y, z]), state: { type: 'int', value: idx.get(s) } }
})
const structure = {
  type: 'compound',
  name: '',
  value: {
    DataVersion: { type: 'int', value: 4790 },
    size: list('int', [30, 28, 30]),
    palette: list('compound', palette),
    blocks: list('compound', encoded),
    entities: list('compound', []),
  },
}
await fs.writeFile(`${out}/falling-cases.nbt`, gzipSync(writeUncompressed(structure)))
await fs.writeFile(`${out}/falling-cases.json`, JSON.stringify({ cases, blocks, actions, probes }, null, 2))
await fs.writeFile(
  `${out}/falling-cases.toml`,
  stringify({
    version: '26.1.2',
    mode: 'default',
    seed: 0,
    max_ticks: 80,
    oracle_micro_trace: true,
    source: { path: 'falling-cases.nbt', origin: { x: 0, y: 0, z: 0 }, initialization: 'raw' },
    actions,
    probes,
  }),
)
