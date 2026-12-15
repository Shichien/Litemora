/* eslint-disable test/no-import-node-test -- Use the repository's Node test runner. */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'

const source = await readFile(new URL('../src/js/world/world.js', import.meta.url), 'utf8')
const executable = source.replace(/^import[\s\S]*?from ['"][^'"]+['"]\s*$/gm, '')
  .replace('export default class World', 'class World')
  .replaceAll('import.meta.env.DEV', 'false')

function deferred() {
  let resolve
  const promise = new Promise((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function fixture(stage = '') {
  const gate = deferred()
  const started = deferred()
  const listeners = new Map()
  const events = []
  const errors = []
  const experience = { scene: {}, resources: {}, terrainDataManager: null }
  const emitter = {
    on(name, listener) { listeners.set(name, listener) },
    off(name, listener) {
      if (listeners.get(name) === listener)
        listeners.delete(name)
    },
    emit(name, data) { events.push({ name, data }) },
  }
  const hold = async (name) => {
    if (name === stage) {
      started.resolve()
      await gate.promise
    }
  }
  const World = vm.runInNewContext(`${executable}\n;World`, {
    AbortController,
    performance,
    console: { error: (...args) => errors.push(args), warn: (...args) => errors.push(args), debug() {} },
    emitter,
    Experience: class { constructor() { return experience } },
    WorldStatePersistence: class { scope = { spaceName: 'oldspace', projectionId: 'oldworld' } },
    RedstoneReplayController: class { async initialize() { await hold('replay') } destroy() {} },
    getActiveSpaceName: () => 'oldspace',
    getActiveProjectionId: () => 'oldworld',
  })
  World.prototype._startBootstrapPrefetch = () => ({
    projectionContext: Promise.resolve({ projectionId: 'oldworld', item: {} }),
    backendConfigRecord: Promise.resolve({ config: {} }),
    sharedWorldState: hold('prefetch').then(() => ({})),
  })
  World.prototype._initTerrain = () => hold('terrain')
  World.prototype._ensureProjectionWorldInitialized = async () => {
    await hold('schematic')
    return {}
  }
  World.prototype._applyBackendRuntimeConfig = () => hold('config')
  for (const name of ['_initPlayerAndCamera', '_initEnvironment', '_initBlockInteraction', '_initEffects', '_setupSettingsListeners', '_applySharedPosition', '_scheduleInitialMinecraftSchematicRenderLayerRestore'])
    World.prototype[name] = () => {}
  const world = new World()
  const run = listeners.get('core:ready')()
  return { world, run, gate, started, events, errors, listeners }
}

for (const stage of ['prefetch', 'terrain', 'schematic', 'config', 'replay']) {
  test(`leaving during ${stage} stops startup without late scene events`, async () => {
    const f = fixture(stage)
    await f.started.promise
    f.world.destroy()
    f.gate.resolve()
    await f.run
    assert.equal(f.world.isSceneReady, false)
    assert.equal(f.events.some(event => event.name === 'world:scene-ready'), false)
    assert.deepEqual(f.errors, [])
    assert.equal(f.listeners.has('core:ready'), false)
    f.world.destroy()
  })
}

test('uninterrupted world initialization still completes exactly once', async () => {
  const f = fixture()
  await f.run
  assert.equal(f.world.isSceneReady, true)
  assert.equal(f.events.filter(event => event.name === 'world:scene-ready').length, 1)
  assert.deepEqual(f.errors, [])
})

test('late resource completion is disposed without waking another world', async () => {
  const resourceSource = await readFile(new URL('../src/js/utils/core/resources.js', import.meta.url), 'utf8')
  const executable = resourceSource.replace(/^import[\s\S]*?from ['"][^'"]+['"]\s*$/gm, '')
    .replace('export default class Resources', 'class Resources')
  const events = []
  const Resources = vm.runInNewContext(`${executable}\n;Resources`, {
    Experience: class { renderer = {} },
    emitter: { emit: name => events.push(name) },
    document: { getElementById: () => null },
    clearTimeout,
  })
  Resources.prototype.setLoaders = () => {}
  Resources.prototype.startLoading = () => {}
  const resources = new Resources([{ name: 'old-texture' }])
  resources.destroy()
  let disposed = false
  resources.sourceLoaded({ name: 'old-texture' }, { dispose() {
    disposed = true
  } }, { countInProgress: true })
  resources.sourceFailed({ name: 'old-texture' }, new Error('late failure'), { countInProgress: true })
  resources._emitReadyOnce()
  assert.equal(disposed, true)
  assert.deepEqual(events, [])
})
