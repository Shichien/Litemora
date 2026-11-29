import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const packageUrl = new URL(process.env.REDSTONE_WASM_PACKAGE || '../pkg/redstone_wasm.js', import.meta.url)
const { initSync, RedstoneSim } = await import(packageUrl.href)
initSync({ module: await readFile(new URL('redstone_wasm_bg.wasm', packageUrl)) })

const int = n => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b }
const text = s => { const b = Buffer.from(s); const size = Buffer.alloc(2); size.writeUInt16BE(b.length); return Buffer.concat([size, b]) }
const tag = (kind, name, bytes) => Buffer.concat([Buffer.from([kind]), text(name), bytes])
const compound = fields => Buffer.concat([...fields, Buffer.from([0])])
const list = (kind, values) => Buffer.concat([Buffer.from([kind]), int(values.length), ...values])
// One-stone vanilla structure, assembled in memory without a game install or NBT dependency.
const bytes = tag(10, '', compound([
  tag(3, 'DataVersion', int(4790)),
  tag(9, 'size', list(3, [int(1), int(1), int(1)])),
  tag(9, 'palette', list(10, [compound([tag(8, 'Name', text('minecraft:stone'))])])),
  tag(9, 'blocks', list(10, [compound([
    tag(9, 'pos', list(3, [int(0), int(0), int(0)])),
    tag(3, 'state', int(0)),
  ])])),
]))

const sim = new RedstoneSim(bytes, 'nbt', true)
try {
  assert.equal(sim.tick(), 0)
  assert.equal(JSON.parse(sim.initialize()).length, 1)
  assert.deepEqual(JSON.parse(sim.initialize()), [])
  const before = sim.fingerprint()
  const invalid = [
    [{ type: 'place', pos: [2, 0, 0], name: 'minecraft:stone' }, { type: 'dance' }],
    [{ type: 'place', pos: [2, 0, 0], name: 'minecraft:observer', properties: { facing: 'sideways' } }],
    [{ type: 'remove', pos: [0.5, 0, 0] }],
    [{ type: 'remove', pos: [2147483648, 0, 0] }],
    [{ type: 'place', pos: [2147483647, 0, 0], name: 'minecraft:stone' }],
    [{ type: 'place', pos: [2, 0, 0], name: 'minecraft:stone' }, { type: 'remove', pos: [0, -30000001, 0] }],
  ]
  for (const actions of invalid) {
    assert.throws(() => sim.step_with_actions(JSON.stringify(actions)))
    assert.equal(sim.tick(), 0)
    assert.equal(sim.fingerprint(), before)
  }
  assert.throws(() => sim.interact(2147483647, 0, 0, 'use'))
  assert.equal(sim.tick(), 0)
  assert.equal(sim.fingerprint(), before)
  const [frame] = JSON.parse(sim.step_with_actions(JSON.stringify([
    { type: 'place', pos: [2, 0, 0], name: 'minecraft:redstone_block' },
    { type: 'remove', pos: [2, 0, 0] },
  ])))
  assert.equal(frame.tick, 1)
  assert.deepEqual(frame.changes.map(c => c.state), ['minecraft:redstone_block', 'minecraft:air'])
  assert.equal(sim.block_at(2, 0, 0), 'minecraft:air')
  assert.equal(JSON.parse(sim.step_with_actions('[]'))[0].tick, 2)
  const fields = { inventory: [{ slot: 0, item_id: 'minecraft:stone', count: 1 }], item_count: 1, slot_count: 9, capacity: 576 }
  sim.step_with_actions(JSON.stringify([
    { type: 'place', pos: [3, 0, 0], name: 'minecraft:dropper', properties: { facing: 'east' } },
    { type: 'set_block_entity', pos: [3, 0, 0], data: { kind: 'minecraft:dropper', fields } },
  ]))
  const entity = JSON.parse(sim.block_entities()).find(be => be.pos.join(',') === '3,0,0')
  assert.deepEqual(entity.fields.inventory, fields.inventory)
  assert.equal(entity.fields.item_count, 1)
  assert.notEqual(sim.auxiliary_fingerprint(), '0000000000000000')
  const fallbackSignatures = []
  for (const item_id of ['minecraft:stone', 'minecraft:dirt']) {
    sim.step_with_actions(JSON.stringify([{ type: 'set_block_entity', pos: [3, 0, 0], data: { kind: 'minecraft:dropper', fields: { inventory: [], item_id, item_count: 1, slot_count: 9, capacity: 576 } } }]))
    assert.equal(JSON.parse(sim.block_entities()).find(be => be.pos.join(',') === '3,0,0').fields.item_id, item_id)
    fallbackSignatures.push(sim.auxiliary_fingerprint())
  }
  assert.notEqual(...fallbackSignatures)
  console.log(JSON.stringify({ status: 'passed', package: fileURLToPath(packageUrl), invalidBatches: invalid.length, tick: sim.tick(), sameTickChanges: frame.changes.length, canonicalInventory: entity.fields.inventory, fallbackItemsDistinguished: true }))
}
finally {
  sim.free()
}
