/* eslint-disable test/no-import-node-test -- Node test runner */
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import init, { SchematicWrapper } from 'nucleation'
import nbt from 'prismarine-nbt'
import { restoreRedstoneConnections } from '../src/js/world/terrain/redstone-connections.js'
import { encodeRendererLitematic } from '../src/js/world/terrain/schematic-renderer-encode.js'
import { prepareSchematicRendererBuffer } from '../src/js/world/terrain/schematic-renderer-input.js'
import service from '../src/js/world/terrain/schematic-service.js'

const wire = 'redstone_wire[east=none,north=none,power=7,south=none,west=none]'
function scene(blocks) {
  const palette = { 0: { name: 'minecraft:air', properties: {} } }
  const indices = Array.from({ length: 125 }).fill(0)
  for (const [x, y, z, text] of blocks) {
    const [name, properties = ''] = text.replace(']', '').split('[')
    const index = Object.keys(palette).length
    palette[index] = { name: `minecraft:${name}`, properties: Object.fromEntries(properties.split(',').filter(Boolean).map(value => value.split('='))) }
    indices[x + 5 * (z + 5 * y)] = index
  }
  return { name: 'connections', author: 'test', dataVersion: 4671, size: { x: 5, y: 5, z: 5 }, regions: { Main: { position: { x: 0, y: 0, z: 0 }, size: { x: 5, y: 5, z: 5 }, palette, totalBlocks: 125, _decodedIndices: indices, blockData: service._encodeBlockIndices(indices, Object.keys(palette).length, 125) } } }
}
const get = (s, x = 2, y = 1, z = 2) => service.getBlockAtRuntimePosition({ x, y, z }, s).properties
function repaired(blocks) {
  const schematic = scene([[2, 1, 2, wire], ...blocks])
  restoreRedstoneConnections(schematic, service)
  return get(schematic)
}

test('restores straight, bent and branched dust without changing power', () => {
  assert.deepEqual(repaired([[3, 1, 2, wire]]), { east: 'side', north: 'none', power: '7', south: 'none', west: 'side' })
  const corner = repaired([[3, 1, 2, wire], [2, 1, 1, wire]])
  assert.deepEqual([corner.north, corner.east, corner.south, corner.west], ['side', 'side', 'none', 'none'])
  const branch = repaired([[3, 1, 2, wire], [2, 1, 1, wire], [1, 1, 2, wire]])
  assert.deepEqual([branch.north, branch.east, branch.south, branch.west], ['side', 'side', 'none', 'side'])
})

test('uses actual conductor and support shapes for ascending and descending wire', () => {
  for (const support of ['iron_block', 'glass', 'oak_slab[type=double]']) {
    assert.equal(repaired([[3, 1, 2, support], [3, 2, 2, wire]]).east, 'up', support)
  }
  assert.equal(repaired([[3, 1, 2, 'oak_slab[type=top]'], [3, 2, 2, wire]]).east, 'side')
  for (const support of ['oak_slab[type=bottom]', 'air'])
    assert.equal(repaired([[3, 1, 2, support], [3, 2, 2, wire]]).east, 'none', support)
  assert.equal(repaired([[3, 1, 2, 'oak_trapdoor[half=bottom,open=false,facing=north]'], [3, 2, 2, wire]]).east, 'side')
  assert.equal(repaired([[3, 1, 2, 'stone'], [3, 2, 2, wire], [2, 2, 2, 'stone']]).east, 'none')
  assert.equal(repaired([[3, 1, 2, 'stone'], [3, 2, 2, wire], [2, 2, 2, 'glass']]).east, 'up')
  assert.equal(repaired([[3, 0, 2, wire]]).east, 'side')
  assert.equal(repaired([[3, 0, 2, wire], [3, 1, 2, 'stone']]).east, 'none')
})

test('transparent blockers follow conductor traits in all four directions', () => {
  const directions = [['east', 1, 0], ['west', -1, 0], ['north', 0, -1], ['south', 0, 1]]
  const passThrough = ['glass', 'red_stained_glass', 'tinted_glass', 'ice', 'glowstone', 'sea_lantern', 'oak_leaves', 'honey_block', 'oak_slab[type=top]', 'oak_slab[type=bottom]']
  const blocking = ['stone', 'slime_block', 'oak_slab[type=double]']
  for (const [direction, dx, dz] of directions) {
    const x = 2 + dx
    const z = 2 + dz
    for (const block of passThrough) {
      assert.equal(repaired([[x, 1, z, 'stone'], [x, 2, z, wire], [2, 2, 2, block]])[direction], 'up', `ascending under ${block}: ${direction}`)
      assert.equal(repaired([[x, 0, z, wire], [x, 1, z, block]])[direction], 'side', `descending beside ${block}: ${direction}`)
    }
    for (const block of blocking) {
      assert.equal(repaired([[x, 1, z, 'stone'], [x, 2, z, wire], [2, 2, 2, block]])[direction], 'none', `ascending under ${block}: ${direction}`)
      assert.equal(repaired([[x, 0, z, wire], [x, 1, z, block]])[direction], 'none', `descending beside ${block}: ${direction}`)
    }
    for (const support of ['glass', 'red_stained_glass', 'tinted_glass'])
      assert.equal(repaired([[x, 1, z, support], [x, 2, z, wire]])[direction], 'up', `climbing ${support}: ${direction}`)
  }
})

test('respects repeater and observer directions and connects signal sources', () => {
  for (const facing of ['east', 'west'])
    assert.equal(repaired([[3, 1, 2, `repeater[facing=${facing}]`]]).east, 'side')
  for (const facing of ['north', 'south'])
    assert.equal(repaired([[3, 1, 2, `repeater[facing=${facing}]`]]).east, 'none')
  assert.equal(repaired([[3, 1, 2, 'observer[facing=east]']]).east, 'side')
  assert.equal(repaired([[3, 1, 2, 'observer[facing=west]']]).east, 'none')
  for (const name of ['lever', 'stone_button', 'redstone_torch', 'comparator', 'redstone_block', 'target', 'lightning_rod', 'sculk_sensor'])
    assert.equal(repaired([[3, 1, 2, name]]).east, 'side', name)
  assert.equal(repaired([[3, 1, 2, 'piston']]).east, 'none')
})

test('keeps isolated dots and explicit saved shapes, and is idempotent', () => {
  assert.equal(repaired([]).east, 'none')
  const s = scene([[2, 1, 2, wire.replace('east=none', 'east=side')], [2, 1, 1, wire]])
  const before = { ...get(s) }
  restoreRedstoneConnections(s, service)
  assert.deepEqual(get(s), before)
  assert.equal(restoreRedstoneConnections(s, service).size, 0)
})

test('connects across regions with negative sizes', () => {
  const s = scene([[2, 1, 2, wire]])
  const second = scene([[0, 1, 2, wire]]).regions.Main
  second.position = { x: 7, y: 0, z: 0 }
  second.size.x = -5
  s.regions.Second = second
  restoreRedstoneConnections(s, service)
  assert.equal(get(s).east, 'side')
})

await init({ module_or_path: await readFile(new URL('../node_modules/nucleation/nucleation_bg.wasm', import.meta.url)) })

test('actual renderer receives repaired Litematic states and preserves unrelated NBT', async () => {
  const source = encodeRendererLitematic(scene([[2, 1, 2, wire], [3, 1, 2, wire]]))
  const parsed = (await nbt.parse(Buffer.from(source))).parsed
  parsed.value.Regions.value.Main.value.TileEntities.value.value.push({ id: { type: 'string', value: 'minecraft:chest' }, custom: { type: 'string', value: 'preserve inventory' } })
  const original = nbt.writeUncompressed(parsed)
  const converted = await prepareSchematicRendererBuffer(original.buffer.slice(original.byteOffset, original.byteOffset + original.byteLength))
  const after = nbt.simplify((await nbt.parse(Buffer.from(converted))).parsed)
  assert.deepEqual(after.Regions.Main.TileEntities, [{ id: 'minecraft:chest', custom: 'preserve inventory' }])
  const wrapper = new SchematicWrapper()
  try {
    wrapper.from_data(new Uint8Array(converted))
    assert.match(wrapper.get_block_string(2, 1, 2), /east=side/)
    assert.match(wrapper.get_block_string(2, 1, 2), /power=7/)
    assert.match(wrapper.get_block_string(3, 1, 2), /west=side/)
  }
  finally { wrapper.free() }
})

for (const version of [1, 2, 3]) {
  test(`Sponge v${version} repairs wire in real renderer`, async () => {
    const tag = (type, value) => ({ type, value })
    const blocks = { Palette: tag('compound', { [`minecraft:${wire}`]: tag('int', 0) }), BlockData: tag('byteArray', [0, 0]), BlockEntities: tag('list', { type: 'compound', value: [] }) }
    const root = { Version: tag('int', version), DataVersion: tag('int', 4671), Width: tag('short', 2), Height: tag('short', 1), Length: tag('short', 1), ...blocks }
    if (version === 3) {
      delete root.Palette
      delete root.BlockData
      root.Blocks = tag('compound', { Palette: blocks.Palette, Data: blocks.BlockData, BlockEntities: blocks.BlockEntities })
    }
    const source = nbt.writeUncompressed({ name: '', ...tag('compound', version === 3 ? { Schematic: tag('compound', root) } : root) })
    const converted = await prepareSchematicRendererBuffer(source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength))
    const wrapper = new SchematicWrapper()
    try {
      wrapper.from_data(new Uint8Array(converted))
      assert.match(wrapper.get_block_string(0, 0, 0), /east=side/)
      assert.match(wrapper.get_block_string(1, 0, 0), /west=side/)
    }
    finally { wrapper.free() }
  })
}

test('legacy MCEdit dust imports with restored connections without changing the source', async () => {
  const tag = (type, value) => ({ type, value })
  const original = nbt.writeUncompressed({ name: '', ...tag('compound', {
    Width: tag('short', 2),
    Height: tag('short', 1),
    Length: tag('short', 1),
    Materials: tag('string', 'Alpha'),
    Blocks: tag('byteArray', [55, 55]),
    Data: tag('byteArray', [7, 0]),
  }) })
  const source = original.buffer.slice(original.byteOffset, original.byteOffset + original.byteLength)
  const parsed = await service.parseArrayBuffer(source, { remember: false })
  assert.equal(get(parsed, 0, 0, 0).east, 'side')
  assert.equal(get(parsed, 0, 0, 0).power, '7')
  const converted = await prepareSchematicRendererBuffer(source)
  assert.deepEqual(Buffer.from(source), original)
  const wrapper = new SchematicWrapper()
  try {
    wrapper.from_data(new Uint8Array(converted))
    assert.match(wrapper.get_block_string(0, 0, 0), /east=side/)
    assert.match(wrapper.get_block_string(1, 0, 0), /west=side/)
  }
  finally { wrapper.free() }
})
