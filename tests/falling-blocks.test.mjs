/* eslint-disable test/no-import-node-test -- Node test runner */
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import test from 'node:test'
import { initSync, RedstoneSim } from '../src/js/world/redstone-sim/pkg/redstone_wasm.js'

initSync({ module: await fs.readFile(new URL('../src/js/world/redstone-sim/pkg/redstone_wasm_bg.wasm', import.meta.url)) })

test('27 falling block types match official Java 26.1.2 across 35 scenarios and 80 ticks', async () => {
  const fixture = JSON.parse(await fs.readFile(new URL('./fixtures/falling-blocks-oracle.json', import.meta.url)))
  const sim = new RedstoneSim(await fs.readFile(new URL('./fixtures/falling-blocks.nbt', import.meta.url)), 'nbt', false)
  try {
    sim.initialize()
    const expected = fixture.positions.map(() => 'minecraft:air')
    for (let tick = 1; tick <= fixture.ticks; tick++) {
      const actions = fixture.actions.filter(action => action.tick === tick).map(action => ({
        type: action.type === 'break_block' ? 'remove' : 'place',
        pos: [action.pos.x, action.pos.y, action.pos.z],
        ...(action.name ? { name: action.name, properties: action.properties } : {}),
      }))
      sim.step_with_actions(JSON.stringify(actions))
      for (const [index, state] of fixture.frames.find(frame => frame.tick === tick)?.changes || []) expected[index] = state
      for (const [index, position] of fixture.positions.entries()) {
        assert.equal(sim.block_at(...position), expected[index], `tick ${tick}, position ${position.join(',')}`)
      }
    }
  }
  finally {
    sim.free()
  }
})

test('sand-driven 5x5 door opens completely after a close/open cycle', async () => {
  const source = await fs.readFile(new URL('./fixtures/zero-tick-vault-5x5.litematic', import.meta.url))
  const sim = new RedstoneSim(source, 'litematic', false)
  try {
    sim.initialize()
    for (let tick = 1; tick <= 120; tick++) {
      if (tick === 13 || tick === 65)
        sim.interact(4, 10, 13, 'lever')
      else sim.step(1)
    }
    for (let y = 9; y <= 13; y++) {
      for (let z = 9; z <= 13; z++) {
        for (let x = 8; x <= 10; x++) assert.equal(sim.block_at(x, y, z), 'minecraft:air', `doorway ${x},${y},${z}`)
      }
    }
  }
  finally {
    sim.free()
  }
})
