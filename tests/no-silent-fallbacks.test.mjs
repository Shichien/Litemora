/* eslint-disable test/no-import-node-test -- Node test runner */
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { readSpaceJson } from '../functions/api/_space.js'
import { readGalleryJson } from '../functions/api/gallery/_shared.js'

for (const [name, read] of [
  ['world', readSpaceJson],
  ['gallery', readGalleryJson],
]) {
  test(`${name}: missing data has an explicit default, corrupted data rejects`, async () => {
    const missing = { marker: 'absent' }
    assert.equal(await read({ get: async () => null }, 'key', missing), missing)
    await assert.rejects(read({ get: async () => '{broken' }, 'key', missing), SyntaxError)
    await assert.rejects(
      read(
        {
          get: async () => {
            throw new Error('storage unavailable')
          },
        },
        'key',
        missing,
      ),
      /storage unavailable/,
    )
    assert.deepEqual(await read({ get: async () => '{"items":[]}' }, 'key', missing), { items: [] })
  })
}

test('local JSON reader defaults only for absent files and propagates invalid JSON', async () => {
  const text = await readFile(new URL('../dev/mock-api/helpers.js', import.meta.url), 'utf8')
  const start = text.indexOf('export async function readJsonFileOr(')
  const end = text.indexOf('export async function writeJsonFile', start)
  const reader = vm.runInNewContext(`${text.slice(start, end).replace('export ', '')}\n;readJsonFileOr`, {
    fs: { readFile },
  })
  const dir = await mkdtemp(path.join(os.tmpdir(), 'litemora-json-'))
  try {
    assert.equal(await reader(path.join(dir, 'missing.json'), 'empty'), 'empty')
    await writeFile(path.join(dir, 'bad.json'), '{bad')
    await assert.rejects(reader(path.join(dir, 'bad.json'), 'empty'), { name: 'SyntaxError' })
    await assert.rejects(reader(dir, 'empty'))
  }
  finally {
    await rm(dir, { recursive: true, force: true })
  }
})

async function galleryClient(fetch) {
  const text = await readFile(new URL('../src/js/gallery/gallery-api.js', import.meta.url), 'utf8')
  const executable = text
    .replace(/^import[\s\S]*?from ['"][^'"]+['"]\s*$/gm, '')
    .replaceAll('export async function ', 'async function ')
  return vm.runInNewContext(
    `${executable}\n;({fetchDiscoverProjectionFeed,checkProjectionNameAvailability,checkSpaceNameAvailability})`,
    {
      fetch,
      URL,
      window: { location: { origin: 'https://example.test', hostname: 'example.test' } },
      getAdminAuthToken: () => '',
      normalizeProjectionSlug: v => String(v).toLowerCase(),
      ensureProjectionDisplayName: ({ projectionName }) => projectionName,
    },
  )
}

test('discovery and name checks propagate network errors rather than returning cached success', async () => {
  const api = await galleryClient(async () => {
    throw new Error('network down')
  })
  await assert.rejects(api.fetchDiscoverProjectionFeed(), /network down/)
  await assert.rejects(api.checkProjectionNameAvailability('test', 'door'), /network down/)
  await assert.rejects(api.checkSpaceNameAvailability('test'), /network down/)
})

test('space checks do not declare availability when the static storage endpoint returns 500', async () => {
  const api = await galleryClient(async (url) => {
    if (String(url).startsWith('/api/gallery')) {
      return new Response(JSON.stringify({ items: [], profile: null }), {
        headers: { 'Content-Type': 'application/json' },
      })
    }
    return new Response('server error', { status: 500 })
  })
  await assert.rejects(api.checkSpaceNameAvailability('test'), /space_availability_check_failed/)
})

test('local API async failures reach the server error handler instead of hanging the request', async () => {
  const text = await readFile(new URL('../dev/mock-api/index.js', import.meta.url), 'utf8')
  const executable = text.replace(/^import[^\n]+\n/gm, '').replace('export function ', 'function ')
  let route
  const error = new Error('corrupt stored record')
  const register = vm.runInNewContext(`${executable}\n;registerMockApi`, {
    registerAuthMockApi() {},
    registerDiscoverMockApi(routes) {
      routes.use('/api/discover', async () => {
        throw error
      })
    },
    registerGalleryMockApi() {},
    registerWorldMockApi() {},
  })
  register(
    {
      use(_path, handler) {
        route = handler
      },
    },
    {},
  )
  const forwarded = await new Promise(resolve => route({}, {}, resolve))
  assert.equal(forwarded, error)
})

test('discovery reads its maintained index without rebuilding or writing data during a GET', async () => {
  const { onRequestGet } = await import('../functions/api/discover.js')
  const missing = await onRequestGet({ env: {}, request: new Request('https://example.test/api/discover') })
  assert.equal(missing.status, 503)
  const response = await onRequestGet({
    env: { LITEMORA_SPACE_KV: {
      async get() { return null },
      async list() { assert.fail('GET must not scan legacy manifests') },
      async put() { assert.fail('GET must not rebuild the index') },
    } },
    request: new Request('https://example.test/api/discover'),
  })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { items: [] })
  const malformed = await onRequestGet({ env: { LITEMORA_SPACE_KV: { get: async () => '{}' } }, request: new Request('https://example.test/api/discover') })
  assert.equal(malformed.status, 500)
})
