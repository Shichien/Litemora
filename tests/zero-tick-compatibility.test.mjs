/* eslint-disable test/no-import-node-test -- Node test runner */
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import test from 'node:test'
import { gunzipSync } from 'node:zlib'
import { writeUncompressed } from 'prismarine-nbt'
import { initSync, RedstoneSim } from '../src/js/world/redstone-sim/pkg/redstone_wasm.js'
import { advanceUntilRest, runSwitchToRest, simulatorFromWasm } from '../src/js/world/redstone-sim/switch-animation.js'
import { recordSwitchReplay } from '../src/js/world/redstone-sim/switch-recorder.js'

initSync({ module: await fs.readFile(new URL('../src/js/world/redstone-sim/pkg/redstone_wasm_bg.wasm', import.meta.url)) })
const fixtures = new URL('./fixtures/zero-tick-doors/', import.meta.url)
const cases = JSON.parse(await fs.readFile(new URL('sources.json', fixtures)))
for (const sample of cases) {
  test(`${sample.id}: every tick matches official saved-state replay`, async () => {
    const expected = JSON.parse(gunzipSync(await fs.readFile(new URL(`${sample.id}.oracle.json.gz`, fixtures))))
    const native = new RedstoneSim(await fs.readFile(new URL(sample.file, fixtures)), 'litematic', false)
    try {
      native.initialize_saved()
      const values = expected.positions.map(() => 'minecraft:air')
      for (let tick = 1; tick <= expected.ticks; tick++) {
        if (expected.actions.includes(tick))
          native.interact(...expected.switch, 'lever')
        else native.step(1)
        for (const [index, state] of expected.frames.find(frame => frame.tick === tick)?.changes || []) values[index] = expected.states[state]
        for (const [index, pos] of expected.positions.entries()) assert.equal(native.block_at(...pos), values[index], `tick ${tick} position ${pos}`)
      }
    }
    finally { native.free() }
  })
}

test('dropper treats a rejecting composter as a container and preserves its inventory', async () => {
  const native = new RedstoneSim(await fs.readFile(new URL('avogaado-ten-5.litematic', fixtures)), 'litematic', false)
  try {
    const result = recordSwitchReplay(simulatorFromWasm(native), { position: { x: 4, y: 24, z: 108 } })
    assert.equal(result.control.type, 'door')
    const dropper = JSON.parse(native.block_entities()).find(e => e.pos.join(',') === '5,26,122')
    assert.equal(dropper.fields.item_count, 1)
  }
  finally { native.free() }
})

for (const sample of cases) {
  test(`${sample.id}: twenty operations return to the saved resting state`, async () => {
    const native = new RedstoneSim(await fs.readFile(new URL(sample.file, fixtures)), 'litematic', false)
    const sim = simulatorFromWasm(native)
    try {
      sim.initializeSaved()
      assert.equal(advanceUntilRest(sim, () => {}), true)
      const initial = sim.fingerprint()
      for (let i = 0; i < 20; i++) {
        const pos = sample.id === 'avogaado-ten-5' ? [4, 24, 108] : JSON.parse(gunzipSync(await fs.readFile(new URL(`${sample.id}.oracle.json.gz`, fixtures)))).switch
        assert.equal(runSwitchToRest(sim, { x: pos[0], y: pos[1], z: pos[2] }, 'lever', () => {}), true)
        if (i % 2 === 1)
          assert.equal(sim.fingerprint(), initial)
      }
    }
    finally { native.free() }
  })
}

test('rest detection ignores a stationary item age while full cycle equality remains strict', () => {
  const list = (type, value) => ({ type: 'list', value: { type, value } })
  const source = writeUncompressed({ type: 'compound', name: '', value: {
    DataVersion: { type: 'int', value: 4790 },
    size: list('int', [2, 3, 2]),
    palette: list('compound', [{ Name: { type: 'string', value: 'minecraft:stone' } }]),
    blocks: list('compound', [{ pos: list('int', [0, 0, 0]), state: { type: 'int', value: 0 } }]),
    entities: list('compound', [{ pos: list('double', [0.5, 1, 0.5]), blockPos: list('int', [0, 1, 0]), nbt: { type: 'compound', value: {
      id: { type: 'string', value: 'minecraft:item' },
      Age: { type: 'short', value: 0 },
      PickupDelay: { type: 'short', value: 0 },
      Item: { type: 'compound', value: { id: { type: 'string', value: 'minecraft:stone' }, count: { type: 'int', value: 1 } } },
    } } }]),
  } })
  const native = new RedstoneSim(source, 'nbt', false)
  try {
    native.initialize_saved()
    // Resolve the first ground contact before comparing stationary activity.
    native.step(1)
    const exact = native.fingerprint()
    const activity = native.activity_fingerprint()
    assert.equal(advanceUntilRest(simulatorFromWasm(native), () => {}), true)
    assert.equal(native.activity_fingerprint(), activity)
    assert.notEqual(native.fingerprint(), exact)
    assert.ok(native.tick() < 30)
  }
  finally { native.free() }
})
