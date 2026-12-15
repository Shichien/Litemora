import fs from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { writeUncompressed } from 'prismarine-nbt'
import { stringify } from 'smol-toml'

const dir = (process.argv[2] || 'output/entity-motion-oracle').replace(/[\\/]?$/, '/')
await fs.mkdir(dir, { recursive: true })
const i = value => ({ type: 'int', value })
const str = value => ({ type: 'string', value })
const list = (type, value) => ({ type: 'list', value: { type, value } })
const scenes = [
  { id: 'item-fall', entity: 'item', position: [0.5, 5, 0.5], fields: { item_id: 'minecraft:stone', item_count: 1 } },
  { id: 'cart-fall', entity: 'minecart', position: [0.5, 5, 0.5], fields: {} },
  { id: 'cart-piston', entity: 'minecart', position: [1.5, 1, 0.5], fields: { no_gravity: true }, piston: true },
  {
    id: 'item-piston',
    entity: 'item',
    position: [1.5, 1, 0.5],
    fields: { no_gravity: true, item_id: 'minecraft:stone', item_count: 1 },
    piston: true,
  },
  {
    id: 'stand-slime',
    entity: 'armor_stand',
    position: [2.5, 1, 0.5],
    fields: { no_gravity: true },
    piston: true,
    load: 'slime_block',
  },
  {
    id: 'stand-honey',
    entity: 'armor_stand',
    position: [1.5, 1.9375, 0.5],
    fields: {},
    piston: true,
    load: 'honey_block',
  },
]
scenes.push(
  {
    id: 'cart-retract',
    entity: 'minecart',
    position: [1.5, 1, 0.5],
    fields: { no_gravity: true },
    piston: true,
    retract: true,
  },
  {
    id: 'stand-slime-up',
    entity: 'armor_stand',
    position: [0.5, 3, 0.5],
    fields: {},
    piston: true,
    load: 'slime_block',
    vertical: true,
  },
)
scenes.push({
  id: 'cart-piston-detector',
  entity: 'minecart',
  position: [1.5, 1, 0.5],
  fields: { no_gravity: true },
  piston: true,
  detector: true,
})
for (const c of scenes) {
  const blocks = []
  for (let x = -2; x <= 6; x++) {
    for (let z = -2; z <= 2; z++) blocks.push([x, 0, z, 'stone', {}])
  }
  if (c.piston) {
    blocks.push([0, 1, 0, 'piston', { facing: c.vertical ? 'up' : 'east', extended: 'false' }])
    if (c.load)
      blocks.push([c.vertical ? 0 : 1, c.vertical ? 2 : 1, 0, c.load, {}])
  }
  if (c.detector)
    blocks.push([2, 1, 0, 'detector_rail', { shape: 'east_west', powered: 'false', waterlogged: 'false' }])
  const min = [-2, 0, -2]
  const size = [9, 7, 5]
  const palette = []
  const index = new Map()
  const encoded = blocks.map(([x, y, z, name, props]) => {
    const key = name + JSON.stringify(props)
    if (!index.has(key)) {
      index.set(key, palette.length)
      const entry = { Name: str(`minecraft:${name}`) }
      if (Object.keys(props).length) {
        entry.Properties = {
          type: 'compound',
          value: Object.fromEntries(Object.entries(props).map(([k, v]) => [k, str(v)])),
        }
      }
      palette.push(entry)
    }
    return { pos: list('int', [x - min[0], y - min[1], z - min[2]]), state: i(index.get(key)) }
  })
  const nbt = {
    type: 'compound',
    name: '',
    value: {
      DataVersion: i(4790),
      size: list('int', size),
      palette: list('compound', palette),
      blocks: list('compound', encoded),
      entities: list('compound', []),
    },
  }
  await fs.writeFile(`${dir + c.id}.nbt`, gzipSync(writeUncompressed(nbt)))
  const actions = [
    { tick: 1, type: 'spawn_entity', id: 42, kind: `minecraft:${c.entity}`, position: c.position, fields: c.fields },
  ]
  if (c.piston)
    actions.push({ tick: 3, type: 'set_block', pos: { x: -1, y: 1, z: 0 }, name: 'minecraft:redstone_block' })
  if (c.retract)
    actions.push({ tick: 7, type: 'break_block', pos: { x: -1, y: 1, z: 0 } })
  const scene = {
    version: '26.1.2',
    mode: 'default',
    seed: 0,
    max_ticks: 20,
    oracle_micro_trace: true,
    source: { path: `${c.id}.nbt`, initialization: 'raw', origin: { x: min[0], y: min[1], z: min[2] } },
    actions,
    probes: [
      { name: 'position', type: 'entity_field', id: 42, field: 'position' },
      { name: 'motion', type: 'entity_field', id: 42, field: 'motion' },
    ],
  }
  if (c.detector)
    scene.probes.push({ name: 'detector', type: 'property', pos: { x: 2, y: 1, z: 0 }, property: 'powered' })
  await fs.writeFile(`${dir + c.id}.toml`, stringify(scene))
  await fs.writeFile(`${dir + c.id}.json`, JSON.stringify({ ...c, min, ticks: 20 }))
}
await fs.writeFile(`${dir}scenes.json`, JSON.stringify(scenes))
