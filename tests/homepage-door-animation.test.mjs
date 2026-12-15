/* eslint-disable test/no-import-node-test -- Node test runner */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createDoorPlayback } from '../src/js/landing/piston-door-playback.js'

const bytes = await readFile(new URL('../public/homepage/piston-door-56.glb', import.meta.url))
const model = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString())
const playback = model.scenes[0].extras.playback
const nodes = new Map(model.nodes.filter(node => node.name?.startsWith('frameblock_')).map(node => [Number(node.name.slice(11)), node]))

test('both textured lever poses attach to the east side of the fixed input block', () => {
  const support = [...nodes].find(([, node]) => node.extras.blockState === 'minecraft:light_gray_concrete' && node.matrix.slice(12, 15).join() === '0,7,2')
  assert.ok(support)
  for (const track of Object.values(playback))
    assert.ok(track.frames.every(frame => frame.nodes.includes(support[0])))
  for (const powered of [false, true]) {
    const lever = model.nodes.find(node => node.name === `input_lever_${powered}`)
    assert.equal(lever.extras.blockState, `minecraft:lever[face=wall,facing=east,powered=${powered}]`)
    assert.deepEqual(lever.matrix.slice(12, 15), [1, 7, 2])
    assert.ok(lever.children.length)
  }
})

test('the closed door holds powered dust until the first lever click, including after a full cycle', () => {
  const clock = createDoorPlayback(playback)
  const wire = () => clock.frame.nodes.map(id => nodes.get(id).extras.blockState).find(state => state.startsWith('minecraft:redstone_wire['))
  assert.match(wire(), /power=15/)
  clock.request(true)
  assert.match(wire(), /power=0,/)
  clock.advance(2300)
  assert.match(wire(), /power=0,/)
  clock.request(false)
  assert.match(wire(), /power=15/)
  clock.advance(2100)
  assert.match(wire(), /power=15/)
})

test('each recorded sequence runs at 20 ticks per second', () => {
  const clock = createDoorPlayback(playback)
  clock.request(true)
  clock.advance(2250)
  assert.equal(clock.tick, 45)
  assert.equal(clock.moving, true)
  clock.advance(50)
  assert.equal(clock.tick, 46)
  assert.equal(clock.moving, false)
  clock.request(false)
  clock.advance(2050)
  assert.equal(clock.tick, 41)
  assert.equal(clock.moving, true)
  clock.advance(50)
  assert.equal(clock.tick, 42)
  assert.equal(clock.moving, false)
})

test('mid-motion requests preserve the active sequence and carry remaining elapsed time', () => {
  const clock = createDoorPlayback(playback)
  clock.request(true)
  clock.advance(400)
  clock.request(false)
  assert.equal(clock.track, playback.open)
  assert.equal(clock.tick, 8)
  clock.advance(1925)
  assert.equal(clock.track, playback.closed)
  assert.equal(clock.tick, 0.5)
  clock.advance(2075)
  assert.equal(clock.tick, 42)
  assert.equal(clock.moving, false)
})

test('latest request cancels a queued reversal without restarting motion', () => {
  const clock = createDoorPlayback(playback)
  clock.request(true)
  clock.advance(400)
  clock.request(false)
  clock.request(true)
  clock.advance(1900)
  assert.equal(clock.track, playback.open)
  assert.equal(clock.tick, 46)
  assert.equal(clock.moving, false)
})

test('render frame cadence does not alter the simulation clock', () => {
  const clock = createDoorPlayback(playback)
  clock.request(true)
  for (let frame = 0; frame < 120; frame++) clock.advance(1000 / 120)
  assert.ok(Math.abs(clock.tick - 20) < 1e-10)
  clock.advance(1300)
  assert.ok(Math.abs(clock.tick - 46) < 1e-10)
})

test('baked piston retractions have a moving head, both rod lengths and a stationary extended base', () => {
  const directions = { down: [0, -1, 0], up: [0, 1, 0], north: [0, 0, -1], south: [0, 0, 1], west: [-1, 0, 0], east: [1, 0, 0] }
  let retractions = 0
  for (const track of Object.values(playback)) {
    for (const motion of track.motions) {
      const state = nodes.get(motion.node).extras.blockState
      if (state.startsWith('minecraft:piston_head[')) {
        assert.match(nodes.get(motion.shortNode).extras.blockState, /short=true/)
      }
      if (!motion.retracting)
        continue
      retractions++
      const base = nodes.get(motion.baseNode)
      assert.match(base.extras.blockState, /extended=true/)
      assert.deepEqual(base.matrix.slice(12, 15), motion.position)
      const facing = state.match(/facing=(\w+)/)[1]
      assert.deepEqual(motion.source.map((value, axis) => value - motion.position[axis]), directions[facing])
      assert.match(state, /piston_head/)
    }
  }
  assert.equal(retractions, 39)
})

test('open and close sequences meet at identical block snapshots', () => {
  const snapshot = frame => frame.nodes.map((index) => {
    const node = nodes.get(index)
    return JSON.stringify([node.matrix?.slice(12, 15) || [0, 0, 0], node.extras.blockState])
  }).sort()
  assert.deepEqual(snapshot(playback.open.frames.at(-1)), snapshot(playback.closed.frames[0]))
  assert.deepEqual(snapshot(playback.closed.frames.at(-1)), snapshot(playback.open.frames[0]))
})
