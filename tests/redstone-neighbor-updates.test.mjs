/* eslint-disable test/no-import-node-test -- Node test runner */
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import test from 'node:test'
import { gunzipSync, gzipSync } from 'node:zlib'
import { parse, writeUncompressed } from 'prismarine-nbt'
import { initSync, RedstoneSim } from '../src/js/world/redstone-sim/pkg/redstone_wasm.js'

initSync({ module: await fs.readFile(new URL('../src/js/world/redstone-sim/pkg/redstone_wasm_bg.wasm', import.meta.url)) })
const fixtures = new URL('./fixtures/redstone-neighbor-updates/', import.meta.url)
const sources = JSON.parse(await fs.readFile(new URL('sources.json', fixtures)))

for (const sample of sources) {
  test(`${sample.id}: neighbor updates match the complete official saved-state trace`, async () => {
    const expected = JSON.parse(gunzipSync(await fs.readFile(new URL(`${sample.id}.oracle.json.gz`, fixtures))))
    const native = new RedstoneSim(await fs.readFile(new URL(sample.file, fixtures)), sample.format, false)
    try {
      native.initialize_saved()
      const values = expected.positions.map(() => 0)
      const frames = new Map(expected.frames.map(frame => [frame.tick, frame.changes]))
      const actions = new Map(expected.actions.map(action => [action.tick, action]))
      for (let tick = 1; tick <= expected.ticks; tick++) {
        const action = actions.get(tick)
        if (action)
          native.interact(...action.position, action.kind)
        else native.step(1)
        for (const [index, state] of frames.get(tick) || []) values[index] = state
        for (const [index, position] of expected.positions.entries()) {
          assert.equal(native.block_at(...position), expected.states[values[index]], `tick ${tick}, position ${position}`)
        }
      }
    }
    finally { native.free() }
  })
}

test('legacy cauldron levels load as water cauldrons before data version 2679', async () => {
  const native = new RedstoneSim(await fs.readFile(new URL('algi-fast6.litematic', fixtures)), 'litematic', false)
  try {
    assert.equal(JSON.parse(native.info()).dataVersion, 2580)
    const blocks = JSON.parse(native.blocks())
    assert.ok(blocks.some(block => block[3] === 'minecraft:water_cauldron[level=1]'))
    assert.ok(blocks.some(block => block[3] === 'minecraft:water_cauldron[level=3]'))
  }
  finally { native.free() }
})

test('a modern cauldron with a legacy level remains an invalid state', async () => {
  const { parsed } = await parse(await fs.readFile(new URL('algi-fast6.litematic', fixtures)))
  parsed.value.MinecraftDataVersion.value = 2679
  const bytes = gzipSync(writeUncompressed(parsed))
  assert.throws(() => new RedstoneSim(bytes, 'litematic', false), /minecraft:cauldron/)
})
