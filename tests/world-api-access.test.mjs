/* eslint-disable test/no-import-node-test -- Use the repository's Node test runner. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { issueAccountSession } from '../functions/api/auth/_shared.js'
import { onRequestGet as debugState } from '../functions/api/debug/world-state.js'
import { onRequestDelete as deleteItem } from '../functions/api/gallery/item.js'
import { onRequestPost as createItem } from '../functions/api/gallery/items.js'
import { onRequestGet as config, onRequestPost as saveConfig } from '../functions/api/world-config.js'
import { onRequestPost as saveState, onRequestGet as state } from '../functions/api/world-state.js'

function fixture(items = [{ id: 'item-001', projectionSlug: 'privateworld', routeId: 'privatealias', visibility: 'private' }]) {
  const data = new Map()
  const put = (key, value) => data.set(key, JSON.stringify(value))
  put('gallery:space:testspace:profile', { ownerAccountId: 'owner' })
  put('gallery:space:testspace:manifest', { items })
  for (const item of items) {
    put(`gallery:space:testspace:item:${item.id}`, item)
    for (const id of new Set([item.id, item.projectionSlug, item.routeId].filter(Boolean))) {
      put(`space:testspace:projection:${id}:world-config`, { marker: id })
      put(`space:testspace:projection:${id}:world-state`, { worldState: { schematicOnlyMode: true }, modifications: { block: 7 } })
    }
  }
  const listCalls = []
  const kv = {
    async get(key) { return data.get(key) ?? null },
    async put(key, value) { data.set(key, value) },
    async delete(key) { data.delete(key) },
    async list({ prefix, cursor }) {
      listCalls.push({ prefix, cursor })
      const names = [...data.keys()].filter(key => key.startsWith(prefix)).sort()
      const offset = Number(cursor || 0)
      const end = Math.min(names.length, offset + 2)
      return { keys: names.slice(offset, end).map(name => ({ name })), cursor: String(end), list_complete: end === names.length }
    },
  }
  const env = { LITEMORA_SPACE_KV: kv, LITEMORA_SESSION_SECRET: 'test-only-secret' }
  async function context(projection, { method = 'GET', body, account, endpoint = 'world-state' } = {}) {
    const headers = { 'Content-Type': 'application/json' }
    if (account) {
      const session = await issueAccountSession(env, { id: account, provider: 'github' })
      headers.Authorization = `Bearer ${session.token}`
    }
    return {
      env,
      request: new Request(`https://example.test/api/${endpoint}?space=testspace&projection=${encodeURIComponent(projection)}&item=${encodeURIComponent(projection)}`, {
        method,
        headers,
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    }
  }
  return { data, put, context, listCalls }
}

test('every world read rejects private ID and slug aliases for guests and other accounts', async () => {
  const f = fixture()
  for (const handler of [config, state, debugState]) {
    for (const projection of ['privateworld', 'item-001', 'privatealias']) {
      for (const account of [undefined, 'other']) {
        const response = await handler(await f.context(projection, { account }))
        assert.equal(response.status, 404)
      }
      assert.equal((await handler(await f.context(projection, { account: 'owner' }))).status, 200)
    }
  }
})

test('public projections remain readable and deleted or nonexistent projections do not expose orphan records', async () => {
  const f = fixture([{ id: 'item-001', projectionSlug: 'publicworld', visibility: 'public' }])
  f.put('space:testspace:projection:orphan:world-config', { secret: true })
  for (const handler of [config, state, debugState]) {
    assert.equal((await handler(await f.context('publicworld'))).status, 200)
    assert.equal((await handler(await f.context('orphan'))).status, 404)
  }
})

test('private legacy manifest entries are protected even if the item record is missing', async () => {
  const f = fixture()
  f.data.delete('gallery:space:testspace:item:item-001')
  for (const handler of [config, state, debugState]) {
    assert.equal((await handler(await f.context('privateworld'))).status, 404)
    assert.equal((await handler(await f.context('privateworld', { account: 'owner' }))).status, 200)
  }
})

test('one, two and three character projections have distinct state and config storage', async () => {
  const names = ['a', 'ab', 'abc']
  const f = fixture(names.map(name => ({ id: `item-${name}`, projectionSlug: name, visibility: 'public' })))
  for (const name of names) {
    const response = await saveState(await f.context(name, { method: 'POST', account: 'owner', body: { modifications: { block: name.length } } }))
    assert.equal(response.status, 200)
    assert.equal((await saveConfig(await f.context(name, { method: 'POST', account: 'owner', body: { marker: name } }))).status, 200)
  }
  for (const name of names) {
    assert.equal((await (await state(await f.context(name))).json()).modifications.block, name.length)
    assert.equal((await (await config(await f.context(name))).json()).marker, name)
  }
  assert.equal(f.data.has('space:testspace:world-state'), false)
  assert.equal(f.data.has('space:testspace:world-config'), false)
})

test('malformed projection identifiers are rejected instead of falling through to space-level data', async () => {
  const f = fixture()
  for (const name of ['../secret', 'bad_name', 'x'.repeat(129)]) {
    for (const handler of [config, state, debugState])
      assert.equal((await handler(await f.context(name))).status, 400)
    for (const handler of [saveConfig, saveState])
      assert.equal((await handler(await f.context(name, { method: 'POST', account: 'owner', body: {} }))).status, 400)
  }
})

test('deletion removes all paginated ID/slug data and same-name recreation starts clean', async () => {
  const f = fixture([{ id: 'item-001', projectionSlug: 'sameworld', visibility: 'public' }])
  for (const id of ['item-001', 'sameworld']) {
    for (let index = 0; index < 5; index++)
      f.put(`space:testspace:projection:${id}:world-state-chunk:${index}`, { c: 1 })
  }
  f.put('space:testspace:projection:sameworld-other:world-state', { preserve: true })
  const response = await deleteItem(await f.context('sameworld', { method: 'DELETE', account: 'owner', endpoint: 'gallery/item' }))
  assert.equal(response.status, 200)
  assert.deepEqual((await response.json()).deletedProjectionIds.sort(), ['item-001', 'sameworld'])
  assert.equal([...f.data.keys()].some(key => key.startsWith('space:testspace:projection:sameworld:') || key.startsWith('space:testspace:projection:item-001:')), false)
  assert.ok(f.data.has('space:testspace:projection:sameworld-other:world-state'))
  assert.ok(f.listCalls.length > 2, 'multiple list pages must be consumed')
  const upload = await createItem(await f.context('', { method: 'POST', account: 'owner', endpoint: 'gallery/items', body: { space: 'testspace', title: 'sameworld', projectionName: 'sameworld', fileName: 'new.litematic', fileBase64: 'AQID' } }))
  assert.equal(upload.status, 200)
  assert.equal((await (await config(await f.context('sameworld'))).json()).__meta.exists, false)
  assert.deepEqual((await (await state(await f.context('sameworld'))).json()).modifications, {})
})
