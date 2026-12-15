/* eslint-disable test/no-import-node-test -- Node test runner */
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import test from 'node:test'
import { initSync, RedstoneSim } from '../src/js/world/redstone-sim/pkg/redstone_wasm.js'
import { runSwitchToRest, simulatorFromWasm } from '../src/js/world/redstone-sim/switch-animation.js'
import { recordSwitchReplay } from '../src/js/world/redstone-sim/switch-recorder.js'

initSync({ module: await fs.readFile(new URL('../src/js/world/redstone-sim/pkg/redstone_wasm_bg.wasm', import.meta.url)) })
const cases = JSON.parse(await fs.readFile(new URL('./fixtures/large-machines/cases.json', import.meta.url)))
for (const c of cases.filter(c => c.input)) {
  test(`${c.id}: original input completes twenty reversible operations`, async () => {
    const native = new RedstoneSim(await fs.readFile(new URL(`../public/entity-circuit-tests/large/${c.id}.litematic`, import.meta.url)), 'litematic', false)
    try {
      const sim = simulatorFromWasm(native)
      const recorded = recordSwitchReplay(sim, { position: c.input, initialState: c.initialState || 'open' })
      assert.equal(recorded.control.mode, 'toggle')
      const initial = native.fingerprint()
      for (let operation = 1; operation <= 20; operation++) {
        assert.ok(runSwitchToRest(sim, c.input, c.input.type, () => {}))
        if (operation % 2 === 0)
          assert.equal(native.fingerprint(), initial, `operation ${operation}`)
        if (c.aperture) {
          const g = c.aperture
          let blocked = 0
          for (let a = g.a[0]; a <= g.a[1]; a++) {
            for (let b = g.b[0]; b <= g.b[1]; b++) {
              if (g.depth.some(d => native.block_at(...(g.normal === 'x' ? [d, a, b] : [a, b, d])) !== 'minecraft:air'))
                blocked++
            }
          }
          assert.equal(blocked, c.initialState === 'closed' ? (operation % 2 ? 0 : 32) : (operation % 2 ? 32 : 0), 'all 32 columns through the full door thickness')
        }
      }
    }
    finally { native.free() }
  })
}

test('large digital clock meets the upstream display and inventory assertions', async () => {
  const checks = JSON.parse(await fs.readFile(new URL('./fixtures/large-machines/clock-checks.json', import.meta.url)))
  const probes = JSON.parse(await fs.readFile(new URL('./fixtures/large-machines/clock-probes.json', import.meta.url)))
  const native = new RedstoneSim(await fs.readFile(new URL('../public/entity-circuit-tests/large/large-digital-clock.litematic', import.meta.url)), 'litematic', false)
  try {
    native.initialize_saved()
    let lampChanges = 0
    for (let tick = 1; tick <= 1200; tick++) {
      const frames = JSON.parse(tick === 1 ? native.interact(20, 5, 0, 'lever') : native.step(1))
      lampChanges += frames.flatMap(f => f.changes).filter(c => c.state.startsWith('minecraft:redstone_lamp[')).length
      for (const check of checks.filter(c => c.tick === tick)) {
        const probe = probes.find(p => p.name === check.probe)
        const { x, y, z } = probe.pos
        const actual = probe.type === 'container_count'
          ? JSON.parse(native.block_entities()).find(e => e.pos.join(',') === [x, y, z].join(','))?.fields.item_count
          : native.block_at(x, y, z).match(new RegExp(`(?:\\[|,)${probe.property}=([^,\\]]+)`))?.[1]
        assert.equal(String(actual), String(check.expected), `tick ${tick}, ${check.probe}`)
      }
    }
    assert.ok(lampChanges > 100)
  }
  finally { native.free() }
})

test('all eight large imports retain their replay data and explicit success or diagnostic scope', async () => {
  const { gunzipSync } = await import('node:zlib')
  const { packRedstoneReplay } = await import('../src/js/world/redstone-replay-data.js')
  const imports = JSON.parse(await fs.readFile(new URL('./fixtures/large-machines/imports.json', import.meta.url)))
  assert.equal(imports.entries.length, 8)
  for (const c of imports.entries) {
    const bytes = await fs.readFile(new URL(`../public/entity-circuit-tests/large/${c.file}`, import.meta.url))
    assert.ok(bytes.length > 0)
    const replay = JSON.parse(gunzipSync(await fs.readFile(new URL(`../public/entity-circuit-tests/large/${c.id}.replay.json.gz`, import.meta.url))))
    assert.equal(replay.totalTicks, c.ticks)
    assert.ok(replay.changeCount > 0)
    assert.doesNotThrow(() => packRedstoneReplay(replay))
    if (['double7x8', 'algi-fast6'].includes(c.id))
      assert.match(c.description, /诊断样本/)
    if (c.id === 'large-cpu8bit') {
      assert.equal(c.declaredBlocks, 479721)
      assert.match(c.description, /输出未认证/)
    }
  }
})
