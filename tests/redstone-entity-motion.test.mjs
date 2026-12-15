/* eslint-disable test/no-import-node-test -- Node test runner */
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import test from 'node:test'
import { writeUncompressed } from 'prismarine-nbt'
import { initSync, RedstoneSim } from '../src/js/world/redstone-sim/pkg/redstone_wasm.js'

initSync({ module: await fs.readFile(new URL('../src/js/world/redstone-sim/pkg/redstone_wasm_bg.wasm', import.meta.url)) })
const list = (type, value) => ({ type: 'list', value: { type, value } })
const integer = value => ({ type: 'int', value })
const string = value => ({ type: 'string', value })
function structure(blocks, entities) {
  const palette = []
  const states = new Map()
  const encoded = blocks.map(([x, y, z, name, properties = {}]) => {
    const key = name + JSON.stringify(properties)
    if (!states.has(key)) {
      states.set(key, palette.length)
      palette.push({ Name: string(`minecraft:${name}`), Properties: { type: 'compound', value: Object.fromEntries(Object.entries(properties).map(([k, v]) => [k, string(v)])) } })
    }
    return { pos: list('int', [x, y, z]), state: integer(states.get(key)), ...(name === 'hopper' ? { nbt: { type: 'compound', value: { id: string('minecraft:hopper'), Items: list('compound', []) } } } : {}) }
  })
  return writeUncompressed({ type: 'compound', name: '', value: {
    DataVersion: integer(4790),
    size: list('int', [6, 8, 2]),
    palette: list('compound', palette),
    blocks: list('compound', encoded),
    entities: list('compound', entities.map(({ position, kind, fields = {} }) => ({
      pos: list('double', position),
      blockPos: list('int', position.map(Math.floor)),
      nbt: { type: 'compound', value: { id: string(`minecraft:${kind}`), ...fields } },
    }))),
  } })
}

test('WASM: an off-track falling minecart reaches and powers a detector rail', () => {
  const native = new RedstoneSim(structure([[0, 0, 0, 'stone'], [0, 1, 0, 'detector_rail', { shape: 'east_west', powered: 'false', waterlogged: 'false' }]], [{ kind: 'minecart', position: [0.5, 5, 0.5] }]), 'nbt', false)
  try {
    native.initialize_saved()
    native.step(25)
    assert.match(native.block_at(0, 1, 0), /powered=true/)
  }
  finally { native.free() }
})

test('WASM: a piston pushing a minecart updates its detector in the same tick', () => {
  const blocks = Array.from({ length: 5 }, (_, x) => [x, 0, 0, 'stone'])
  blocks.push([1, 1, 0, 'piston', { facing: 'east', extended: 'false' }], [3, 1, 0, 'detector_rail', { shape: 'east_west', powered: 'false', waterlogged: 'false' }])
  const native = new RedstoneSim(structure(blocks, [{ kind: 'minecart', position: [2.5, 1, 0.5], fields: { NoGravity: { type: 'byte', value: 1 } } }]), 'nbt', false)
  try {
    native.initialize_saved()
    native.step(2)
    assert.match(native.block_at(3, 1, 0), /powered=false/)
    native.step_with_actions(JSON.stringify([{ type: 'set_block', pos: [0, 1, 0], name: 'minecraft:redstone_block' }]))
    assert.match(native.block_at(3, 1, 0), /powered=true/)
  }
  finally { native.free() }
})

test('WASM: an item falls into a hopper instead of remaining suspended', () => {
  const native = new RedstoneSim(structure([[0, 0, 0, 'hopper', { facing: 'down', enabled: 'true' }]], [{ kind: 'item', position: [0.5, 4, 0.5], fields: { Item: { type: 'compound', value: { id: string('minecraft:stone'), count: integer(1) } } } }]), 'nbt', false)
  try {
    native.initialize_saved()
    native.step(30)
    const hopper = JSON.parse(native.block_entities()).find(e => e.kind === 'minecraft:hopper')
    assert.equal(hopper.fields.item_count, 1)
  }
  finally { native.free() }
})

test('WASM: placing a detector rail under an existing cart checks occupancy immediately', () => {
  const native = new RedstoneSim(structure([[0, 0, 0, 'stone'], [0, 1, 0, 'rail', { shape: 'east_west', waterlogged: 'false' }]], [{ kind: 'minecart', position: [0.5, 1.0625, 0.5] }]), 'nbt', false)
  try {
    native.initialize_saved()
    const frames = JSON.parse(native.step_with_actions(JSON.stringify([{ type: 'set_block', pos: [0, 1, 0], name: 'minecraft:detector_rail', properties: { shape: 'east_west', powered: 'false', waterlogged: 'false' } }])))
    assert.match(native.block_at(0, 1, 0), /powered=true/)
    assert.ok(frames[0].pendingScheduledTicks > 0)
    assert.equal(frames[0].pendingBlockingTicks, 0)
  }
  finally { native.free() }
})

test('WASM reports command execution as unsupported instead of classifying it as static', () => {
  const native = new RedstoneSim(structure([[0, 0, 0, 'stone'], [0, 1, 0, 'command_block', { facing: 'north', conditional: 'false' }]], []), 'nbt', false)
  try {
    const info = JSON.parse(native.info())
    assert.equal(info.unsupported['minecraft:command_block'], 1)
    const frames = JSON.parse(native.initialize_saved())
    assert.ok(frames.flatMap(f => f.unsupported).some(e => e.behavior === 'unsupported_active:minecraft:command_block'))
  }
  finally { native.free() }
})
