/* eslint-disable test/no-import-node-test -- Node test runner */
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import test from 'node:test'
import { gunzipSync } from 'node:zlib'
import { parse, simplify } from 'prismarine-nbt'
import { initSync, RedstoneSim } from '../src/js/world/redstone-sim/pkg/redstone_wasm.js'
import { advanceUntilRest, runSwitchToRest, simulatorFromWasm } from '../src/js/world/redstone-sim/switch-animation.js'

const fixtures = new URL('./fixtures/entity-circuits/', import.meta.url)
initSync({ module: await fs.readFile(new URL('../src/js/world/redstone-sim/pkg/redstone_wasm_bg.wasm', import.meta.url)) })
const source = await fs.readFile(new URL('blackm-external-lever.litematic', fixtures))
function blocked(native) {
  let result = 0
  for (let x = 7; x <= 10; x++) {
    for (let y = 4; y <= 7; y++) {
      if ([0, 1, 2, 3, 4].some(z => native.block_at(x, y, z) !== 'minecraft:air'))
        result++
    }
  }
  return result
}

test('BlackM with external lever and all original entities matches 280 official ticks', async () => {
  const expected = JSON.parse(gunzipSync(await fs.readFile(new URL('blackm-single-lever.oracle.json.gz', fixtures))))
  const native = new RedstoneSim(source, 'litematic', false)
  try {
    native.initialize_saved()
    const values = expected.positions.map(() => 0)
    const frames = new Map(expected.frames.map(f => [f.tick, f.changes]))
    for (let tick = 1; tick <= expected.ticks; tick++) {
      if (expected.actions.includes(tick))
        native.interact(...expected.position, 'lever')
      else native.step(1)
      for (const [p, state] of frames.get(tick) || []) values[p] = state
      for (const [p, position] of expected.positions.entries()) assert.equal(native.block_at(...position), expected.states[values[p]], `tick ${tick}, position ${position}`)
    }
  }
  finally { native.free() }
})

test('BlackM completes 20 full 4x4 openings without treating detector polling as motion', () => {
  const native = new RedstoneSim(source, 'litematic', false)
  try {
    const sim = simulatorFromWasm(native)
    sim.initializeSaved()
    assert.ok(advanceUntilRest(sim, () => {}))
    assert.equal(blocked(native), 0)
    let reference
    for (let operation = 1; operation <= 20; operation++) {
      assert.ok(runSwitchToRest(sim, { x: 8, y: 1, z: -3 }, 'lever', () => {}), `operation ${operation} must settle`)
      assert.equal(blocked(native), operation % 2 ? 16 : 0, `operation ${operation} must fully close or open`)
      if (operation % 4 === 0) {
        const blocks = JSON.parse(native.blocks()).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])
        if (reference)
          assert.deepEqual(blocks, reference, 'the complete copper-bulb memory cycle is four operations')
        else reference = blocks
      }
    }
  }
  finally { native.free() }
})

test('the external controller preserves every original BlackM region and all six entities', async () => {
  const originalBytes = await fs.readFile(new URL('./fixtures/redstone-neighbor-updates/blackm-fast4.litematic', import.meta.url))
  const original = simplify((await parse(originalBytes)).parsed)
  const controlled = simplify((await parse(source)).parsed)
  for (const [name, region] of Object.entries(original.Regions)) assert.deepEqual(controlled.Regions[name], region)
  const added = controlled.Regions.ExternalLever
  assert.ok(added)
  assert.equal(added.Position.z + added.Size.z - 1, -1, 'all external wiring stays outside the original z >= 0 volume')
  assert.equal(Object.values(controlled.Regions).reduce((n, region) => n + (region.Entities?.length || 0), 0), 6)
})
