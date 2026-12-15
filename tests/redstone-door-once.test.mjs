/* eslint-disable test/no-import-node-test -- Node test runner */
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'
import { gunzipSync } from 'node:zlib'
import { packRedstoneReplay } from '../src/js/world/redstone-replay-data.js'
import { resolveSwitchType } from '../src/js/world/redstone-sim/switch-types.js'

const source = await fs.readFile(new URL('../src/js/world/redstone-replay-controller.js', import.meta.url), 'utf8')
const executable = source.replace(/^import[\s\S]*?from ['"][^'"]+['"]\s*$/gm, '').replace('export default class RedstoneReplayController', 'class RedstoneReplayController').replaceAll('export function ', 'function ')
const { verifyDoorwaySegments, validateDoorControl, getReplaySwitches } = vm.runInNewContext(`${executable}\n;({ verifyDoorwaySegments, validateDoorControl, getReplaySwitches })`, { resolveSwitchType, blockKey: (x, y, z) => `${x},${y},${z}`, emitter: { emit() {} } })
const base = new URL('../public/piston-door-once/', import.meta.url)
const catalog = JSON.parse(await fs.readFile(new URL('manifest.json', base)))

test('curated piston-door collection has more than 100 separate designs and explicit pending results', () => {
  assert.ok(catalog.length > 100)
  assert.equal(new Set(catalog.map(c => c.id)).size, catalog.length)
  for (const c of catalog) {
    assert.equal(c.checkedOperations, 'one open and one close')
    assert.equal(c.originalFileUnmodified, true)
    assert.equal(c.excludedFromSuccess, c.status !== 'open_close_once_verified')
    if (!c.excludedFromSuccess)
      assert.ok(c.gate && c.control)
    else assert.equal(c.gate, null)
  }
})
for (const c of catalog.filter(c => c.status === 'open_close_once_verified')) {
  test(`${c.id}: one recorded opening and closing prove the entire declared aperture`, async () => {
    const replay = JSON.parse(gunzipSync(await fs.readFile(new URL(`${c.id}.replay.json.gz`, base))))
    const timeline = packRedstoneReplay(replay)
    assert.equal(verifyDoorwaySegments(c.control, timeline), true)
    const validated = validateDoorControl(c.control, replay.totalTicks, getReplaySwitches(timeline), {}, { allowAnySwitch: verifyDoorwaySegments(c.control, timeline) })
    assert.ok(validated)
    assert.equal(validated.mode, 'toggle')
    assert.deepEqual(Object.keys(validated.segments).sort(), ['close', 'open'])
    assert.equal(c.total, (c.gate.a[1] - c.gate.a[0] + 1) * (c.gate.b[1] - c.gate.b[0] + 1))
  })
}

test('door UI presents separate opening and closing controls without replay transport', async () => {
  const panel = await fs.readFile(new URL('../src/vue/components/hud/RedstoneReplayPanel.vue', import.meta.url), 'utf8')
  assert.match(panel, /emitCommand\('door-open'\)/)
  assert.match(panel, /emitCommand\('door-close'\)/)
  assert.match(panel, /v-if="!isOpenCloseDoor" class="transport"/)
})
