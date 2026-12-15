/* eslint-disable test/no-import-node-test -- Node test runner */
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import test from 'node:test'
import { initSync, RedstoneSim } from '../src/js/world/redstone-sim/pkg/redstone_wasm.js'

initSync({ module: await fs.readFile(new URL('../src/js/world/redstone-sim/pkg/redstone_wasm_bg.wasm', import.meta.url)) })
const cases = JSON.parse(await fs.readFile(new URL('./fixtures/imported-machines/workloads.json', import.meta.url)))
function actionsFor(c, tick) {
  return c.actions.filter(a => a.tick === tick).map(({ tick, ...a }) => ({
    ...a,
    pos: Array.isArray(a.pos) ? a.pos : [a.pos.x, a.pos.y, a.pos.z],
    type: { place: 'set_block', remove: 'remove', lever: 'lever', button: 'button', use: 'use', set_block_entity: 'set_block_entity' }[a.type],
  }))
}
function cargo(value) {
  if (Array.isArray(value))
    return value.reduce((n, v) => n + cargo(v), 0)
  if (!value || typeof value !== 'object')
    return 0
  if ((value.item_id || value.id) === 'minecraft:stone')
    return value.count || 0
  return Object.values(value).reduce((n, v) => n + cargo(v), 0)
}
for (const c of cases) {
  test(`imported ${c.id}: actual browser engine meets the declared workload`, async () => {
    const native = new RedstoneSim(await fs.readFile(new URL(`../public/entity-circuit-tests/batch2/${c.id}.litematic`, import.meta.url)), 'litematic', false)
    try {
      const initial = native.fingerprint()
      native.initialize()
      const signals = new Map()
      let removed = 0
      let placed = 0
      let counterSwitches = 0
      let changes = 0
      const doors = []
      for (let tick = 1; tick <= c.ticks; tick++) {
        const actions = actionsFor(c, tick)
        const frames = JSON.parse(actions.length ? native.step_with_actions(JSON.stringify(actions)) : native.step(1))
        for (const frame of frames) {
          assert.equal(frame.unsupported?.length || 0, 0, `unsupported trigger at tick ${tick}`)
          for (const change of frame.changes) {
            changes++
            if (change.previousState.includes('shulker_box') && !change.state.includes('shulker_box'))
              removed++
            if (!change.previousState.includes('shulker_box') && change.state.includes('shulker_box'))
              placed++
            if (change.previousState === 'minecraft:white_concrete' && change.state.startsWith('minecraft:moving_piston['))
              counterSwitches++
            if (/^minecraft:(?:observer|repeater)\[/.test(change.state) && change.state.includes('powered=true') && change.previousState.includes('powered=false')) {
              const key = [change.x, change.y, change.z].join(',')
              const list = signals.get(key) || []
              list.push(tick)
              signals.set(key, list)
            }
          }
        }
        if (c.doorway && [180, 380, 580, 780].includes(tick)) {
          let blocked = 0
          const { min, max } = c.doorway
          for (let x = min[0]; x <= max[0]; x++) {
            for (let y = min[1]; y <= max[1]; y++) {
              for (let z = min[2]; z <= max[2]; z++) {
                if (native.block_at(x, y, z) !== 'minecraft:air')
                  blocked++
              }
            }
          }
          doors.push(blocked)
        }
      }
      assert.ok(changes > 0)
      const inventory = JSON.parse(native.block_entities())
      if (c.id === 'reden-33pidibang-1' || c.id === 'reden-44pdb-1') {
        const size = c.id === 'reden-33pidibang-1' ? 9 : 16
        assert.deepEqual(doors, [size, 0, size, 0])
        assert.equal(native.fingerprint(), initial)
      }
      else if (c.id === 'storagecatalog-cc005') {
        const pulses = signals.get('5,1,4')
        assert.equal(pulses.length, 15)
        assert.ok(pulses.slice(1).every((t, i) => t - pulses[i] === 28))
        assert.equal(native.fingerprint(), initial)
      }
      else if (c.id === 'storagecatalog-cc006') {
        for (const [p, count] of [['0,2,0', 25], ['0,2,3', 22], ['4,2,0', 25], ['8,2,0', 27], ['12,1,0', 24], ['12,3,2', 26]]) assert.equal(signals.get(p)?.length, count, p)
        assert.equal(inventory.reduce((n, e) => n + (e.fields.item_count || 0), 0), 46)
        assert.equal(native.fingerprint(), initial)
      }
      else if (c.id === 'storagecatalog-cc002') {
        assert.equal(counterSwitches, 2)
        assert.equal(inventory.reduce((n, e) => n + (e.fields.item_count || 0), 0), 5)
      }
      else if (c.id === 'reden-ck218-f-01-02-1') {
        const blocks = JSON.parse(native.blocks())
        assert.ok(blocks.some(([x, , , state]) => x > 145 && state === 'minecraft:slime_block'))
        assert.ok(changes > 20000)
      }
      else if (c.id === 'storagecatalog-ml009') {
        assert.deepEqual([removed, placed], [1, 1])
        assert.equal(inventory.find(e => e.pos.join(',') === '3,2,1').fields.item_count, 8)
        assert.equal(inventory.find(e => e.pos.join(',') === '3,3,1').fields.item_count, 63)
        assert.equal(cargo(inventory.map(e => e.fields.inventory)), 1791)
      }
      else if (c.id === 'reden-accessible-loader-v2') {
        assert.deepEqual([removed, placed], [1, 1])
        assert.equal(inventory.find(e => e.pos.join(',') === '2,5,3').fields.item_count, 127)
        assert.equal(inventory.find(e => e.pos.join(',') === '2,5,2').fields.item_count, 127)
        // The full output box is a live item entity; its nested cargo is checked in the native test.
        assert.equal(cargo(inventory.map(e => e.fields.inventory)), 191)
      }
    }
    finally { native.free() }
  })
}
