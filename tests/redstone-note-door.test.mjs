/* eslint-disable test/no-import-node-test -- Node test runner */
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import test from 'node:test'
import { initSync, RedstoneSim } from '../src/js/world/redstone-sim/pkg/redstone_wasm.js'
import { runSwitchToRest, simulatorFromWasm } from '../src/js/world/redstone-sim/switch-animation.js'
import { recordSwitchReplay } from '../src/js/world/redstone-sim/switch-recorder.js'

initSync({ module: await fs.readFile(new URL('../src/js/world/redstone-sim/pkg/redstone_wasm_bg.wasm', import.meta.url)) })
for (const [id, position] of [['minimtrap5', { x: 6, y: 3, z: 6 }], ['stair2x1', { x: 1, y: 8, z: 7 }]]) {
  test(`${id}: note input records a door and restores the entire state after 50 physical interactions`, async () => {
    const native = new RedstoneSim(await fs.readFile(new URL(`./fixtures/redstone-neighbor-updates/${id}.litematic`, import.meta.url)), 'litematic', false)
    try {
      const sim = simulatorFromWasm(native)
      const initialBlocks = JSON.parse(native.blocks())
      const result = recordSwitchReplay(sim, { position, initialState: id === 'minimtrap5' ? 'open' : 'closed' })
      assert.equal(result.control.mode, 'toggle')
      if (id === 'minimtrap5') {
        const states = new Map(initialBlocks.map(([x, y, z, state]) => [`${x},${y},${z}`, state]))
        const blocked = () => {
          let count = 0
          for (let x = 1; x <= 5; x++) {
            for (let z = 1; z <= 5; z++) {
              if ([0, 1, 2, 3].some(y => states.has(`${x},${y},${z}`) && states.get(`${x},${y},${z}`) !== 'minecraft:air'))
                count++
            }
          }
          return count
        }
        assert.equal(blocked(), 0)
        let closed = false
        for (const frame of result.replay.frames) {
          for (const block of frame.changes) states.set(`${block.x},${block.y},${block.z}`, result.replay.palette[block.state])
          if (blocked() === 25)
            closed = true
        }
        assert.ok(closed, 'all 25 doorway columns must close')
        assert.equal(blocked(), 0, 'all 25 doorway columns must reopen')
      }

      const origin = native.fingerprint()
      const auxiliary = native.auxiliary_fingerprint()
      const mechanism = () => JSON.parse(native.blocks()).map(([x, y, z, state]) => [x, y, z, x === position.x && y === position.y && z === position.z ? state.replace(/([[,])note=\d+(?=[,\]])/, '$1note=0') : state]).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])
      const originalBlocks = mechanism()
      for (let i = 1; i <= 50; i++) {
        assert.ok(runSwitchToRest(sim, position, 'note_block', () => {}))
        if (i % 2 === 0) {
          assert.deepEqual(mechanism(), originalBlocks, `operation ${i}`)
          assert.equal(native.auxiliary_fingerprint(), auxiliary)
        }
      }
      assert.equal(native.fingerprint(), origin)
    }
    finally { native.free() }
  })
}
