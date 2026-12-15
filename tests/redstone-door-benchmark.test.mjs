/* eslint-disable test/no-import-node-test -- Node test runner */
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import test from 'node:test'
import { initSync, RedstoneSim } from '../src/js/world/redstone-sim/pkg/redstone_wasm.js'
import { runSwitchToRest, simulatorFromWasm } from '../src/js/world/redstone-sim/switch-animation.js'
import { recordSwitchReplay } from '../src/js/world/redstone-sim/switch-recorder.js'

const base = new URL('../public/door-benchmark-100/', import.meta.url)
const results = JSON.parse(await fs.readFile(new URL('results.json', base)))
initSync({ module: await fs.readFile(new URL('../src/js/world/redstone-sim/pkg/redstone_wasm_bg.wasm', import.meta.url)) })
test('door benchmark contains more than one hundred independent structure records with source and verdict', async () => {
  assert.ok(results.length > 100)
  assert.equal(new Set(results.map(c => c.id)).size, results.length)
  for (const c of results) {
    assert.ok(c.source?.startsWith('http'), c.id)
    assert.ok((await fs.stat(new URL(c.file, base))).size > 0, c.id)
    assert.equal(c.fullDoorwayVerified, false, 'batch repeat checks do not certify apertures')
    if (c.verdict === 'repeat20_pass') {
      assert.ok(c.testedInputs.some(i => i.recordable && i.repeatPass), c.id)
      assert.ok(!Object.keys(c.specialBlocks).some(k => k.includes('command_block')), c.id)
      assert.ok(!c.specialBlocks['minecraft:water'] && !c.specialBlocks['minecraft:lava'], c.id)
    }
  }
})
for (const id of ['mcbuild-1671', 'mcbuild-4222', 'mcbuild-9389']) {
  const c = results.find(c => c.id === id)
  if (!c || c.verdict !== 'repeat20_pass')
    continue
  test(`benchmark ${id}: preserved source repeats its tested input twenty times`, async () => {
    const input = c.testedInputs.find(i => i.repeatPass).input
    const native = new RedstoneSim(await fs.readFile(new URL(c.file, base)), c.format, false)
    try {
      const sim = simulatorFromWasm(native)
      const recording = recordSwitchReplay(sim, { position: input })
      const initial = native.fingerprint()
      for (let i = 1; i <= 20; i++) {
        assert.ok(runSwitchToRest(sim, input, input.type, () => {}))
        if (recording.control.mode === 'pulse' || i % 2 === 0)
          assert.equal(native.fingerprint(), initial)
      }
    }
    finally { native.free() }
  })
}
for (const c of results.filter(c => c.verdict === 'unsupported_command')) {
  test(`benchmark ${c.id}: command-driven design cannot falsely pass door recording`, async () => {
    const native = new RedstoneSim(await fs.readFile(new URL(c.file, base)), c.format, false)
    try {
      assert.ok(Object.keys(JSON.parse(native.info()).unsupported).some(k => k.includes('command_block')))
      if (c.testedInputs[0])
        assert.throws(() => recordSwitchReplay(simulatorFromWasm(native), { position: c.testedInputs[0].input }), e => e.code === 'unsupported_behavior')
    }
    finally { native.free() }
  })
}

for (const [id, file] of [['algi-fast6', 'existing-algi-fast6.litematic'], ['double7x8', 'phantom-double-7x8-reds-bo932jgi.litematic']]) {
  test(`${id}: failing input reproduces the official 200-tick trace rather than an unsupported-block conjecture`, async () => {
    const { gunzipSync } = await import('node:zlib')
    const expected = JSON.parse(gunzipSync(await fs.readFile(new URL(`./fixtures/door-benchmark/${id}.oracle.json.gz`, import.meta.url))))
    const native = new RedstoneSim(await fs.readFile(new URL(file, base)), 'litematic', false)
    try {
      native.initialize_saved()
      const values = expected.positions.map(() => 0)
      const frames = new Map(expected.frames.map(f => [f.tick, f.changes]))
      for (let tick = 1; tick <= expected.ticks; tick++) {
        const action = expected.actions.find(a => a.tick === tick)
        if (action)
          native.interact(...action.position, action.kind)
        else native.step(1)
        for (const [p, state] of frames.get(tick) || []) values[p] = state
        for (const [index, pos] of expected.positions.entries()) assert.equal(native.block_at(...pos), expected.states[values[index]], `tick ${tick} pos ${pos}`)
      }
    }
    finally { native.free() }
  })
}
