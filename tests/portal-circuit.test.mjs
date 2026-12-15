/* eslint-disable test/no-import-node-test -- Node test runner */
import assert from 'node:assert/strict'
import test from 'node:test'
import { homepageGateScenes } from '../scripts/homepage-gate-scenes.mjs'
import { gateModels, portalGates, torchBusPower, tracePortalCircuit } from '../src/js/landing/portal-circuit.js'
import { layoutRail, planRailDevices, planRailRepeaters, railPower } from '../src/js/landing/portal-rail.js'

test('side blocks invert once, repeaters follow the torch, and a second inversion restores the signal', () => {
  for (let length = 1; length <= 120; length++) {
    const tiles = [
      ...Array.from({ length: 14 }, () => ({ shape: 'across' })),
      { shape: 'corner' },
      ...Array.from({ length }, () => ({ shape: 'vertical' })),
      { shape: 'corner' },
      ...Array.from({ length: 17 }, () => ({ shape: 'across' })),
    ]
    for (const range of [12, 14, 15]) {
      const { repeaters, inverters } = planRailDevices(tiles, range)
      assert.equal(inverters.size, length < 10 ? 0 : 2)
      const [upper, lower] = inverters
      if (inverters.size)
        assert.ok([...repeaters].some(i => i > upper + 1 && i < lower))
      for (const i of repeaters) {
        assert.notEqual(tiles[i].shape, 'corner')
        assert.ok(!inverters.has(i) && !inverters.has(i - 1) && !inverters.has(i + 1))
      }
      for (const input of [0, range]) {
        const levels = railPower(tiles, repeaters, input, inverters)
        for (const [i, level] of levels.entries()) {
          const inverted = i > upper && i <= lower
          assert.equal(level > 0, inverted ? !input : Boolean(input))
          if (inverters.has(i - 1) || repeaters.has(i))
            assert.equal(level, level ? 15 : 0)
        }
      }
    }
  }
})

test('the last powered dust can drive a repeater, but dead dust cannot', () => {
  const tiles = Array.from({ length: 33 }, () => ({ shape: 'across' }))
  assert.equal(planRailRepeaters(tiles.slice(0, 15)).size, 0)
  const repeaters = planRailRepeaters(tiles)
  assert.deepEqual([...repeaters], [15, 31])
  const levels = Array.from({ length: 15 }, (_, i) => 15 - i)
  assert.deepEqual(railPower(tiles, repeaters, 15), [...levels, 15, ...levels, 15, 15])
  assert.deepEqual(railPower(tiles, repeaters, 0), Array.from({ length: 33 }).fill(0))
  assert.ok(railPower(tiles, new Set([16]), 15).slice(15).every(power => power === 0))
})

test('corners consume power and move a repeater to the preceding straight cell', () => {
  const tiles = Array.from({ length: 31 }, (_, index) => ({ shape: index === 15 ? 'corner' : 'vertical' }))
  const repeaters = planRailRepeaters(tiles)
  assert.deepEqual([...repeaters], [14, 30])
  assert.deepEqual(railPower(tiles, repeaters, 15).slice(13, 17), [2, 15, 15, 14])
})

test('the last run works with either source of the shared NAND wire', () => {
  const tiles = Array.from({ length: 60 }, () => ({ shape: 'vertical' }))
  const weak = torchBusPower(true, false, 0) - 1
  const strong = torchBusPower(false, true, 0) - 1
  assert.deepEqual([weak, strong], [12, 14])
  const repeaters = planRailRepeaters(tiles, weak)
  assert.equal([...repeaters][0], 12)
  for (const initial of [weak, strong])
    assert.ok(railPower(tiles, repeaters, initial).every(level => level > 0))
})

test('the snake counts across section boundaries and changes direction at each gate', () => {
  const positions = [
    { left: 120, right: 280, y: 100 },
    { left: 360, right: 600, y: 650 },
    { left: 440, right: 520, y: 1100 },
    { left: 40, right: 104, y: 1800 },
  ]
  const paths = layoutRail(positions, 960, 32)
  assert.deepEqual(paths.map(path => path.filter(cell => cell.shape === 'corner').map(cell => cell.angle)), [[0, -90], [90, 180], [0]])
  for (const path of paths) {
    const repeaters = planRailRepeaters(path)
    assert.ok([...repeaters].every(i => path[i].shape !== 'corner'))
    assert.ok(railPower(path, repeaters, 15).every(level => level > 0))
  }
})

test('compact gate scenes keep working inputs, a matching output lamp, and a 2×2 OR footprint', () => {
  const scenes = homepageGateScenes()
  assert.equal(scenes.length, 14)
  for (const { name, width, parts } of scenes) {
    const [, kind, bits] = name.split('-')
    const states = new Map(parts.map(({ position, blockState }) => [position.join(), blockState]))
    const expected = { and: ['11'], or: ['01', '10', '11'], not: ['00'], nand: ['00', '01', '10'] }
    const lit = expected[kind].includes(bits)
    assert.equal(states.get(`${width - 1},0,0`), `minecraft:redstone_lamp[lit=${lit}]`)
    if (kind !== 'not')
      assert.match(states.get(gateModels[kind].lever.join()), /^minecraft:lever/)
    if (kind === 'or') {
      assert.ok(parts.every(({ position: [x, , z] }) => x >= 0 && x <= 1 && z >= -1 && z <= 0))
      assert.match(states.get('0,1,0'), /^minecraft:repeater\[.*facing=west/)
    }
    if (kind === 'and')
      assert.match(states.get('3,1,0'), /^minecraft:target/)
  }
})

test('every switch combination propagates through the gates in page order', () => {
  const bits = [false, true]
  const and = [[0, 0], [0, 1]]
  const or = [[0, 1], [1, 1]]
  const nand = [[1, 1], [1, 0]]
  for (const [source, manifesto, features, discover] of bits.flatMap(a => bits.flatMap(b => bits.flatMap(c => bits.map(d => [a, b, c, d]))))) {
    const circuit = tracePortalCircuit(source, { manifesto, features, discover })
    const first = and[Number(source)][Number(manifesto)]
    const second = or[first][Number(features)]
    const third = 1 - second
    const last = nand[third][Number(discover)]
    const stations = portalGates.map(([name]) => circuit[name])
    assert.deepEqual(stations.map(station => Number(station.input)), [Number(source), first, second, third])
    assert.deepEqual(stations.map(station => Number(station.powered)), [first, second, third, last])
    assert.deepEqual(stations.map(station => station.reverse), [false, true, false, true])
    assert.equal(Number(circuit.footer.powered), last)
  }
})
