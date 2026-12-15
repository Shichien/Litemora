/* eslint-disable test/no-import-node-test -- Use the repository's Node test runner. */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'

const source = await readFile(new URL('../src/vue/components/space/SpaceWorldsPage.vue', import.meta.url), 'utf8')
const start = source.indexOf('async function loadWorlds()')
const end = source.indexOf('\nfunction getProjectionBlockCount', start)
const loadSource = source.slice(start, end)

function fixture() {
  const requests = []
  const context = {
    AbortController,
    props: { spaceName: 'oldspace' },
    authSession: { value: null },
    isLoading: { value: false },
    loadError: { value: '' },
    galleryProfile: { value: null },
    galleryItems: { value: [] },
    galleryViewer: { value: null },
    fetchGallery: (space, session, { signal }) => new Promise((resolve, reject) => {
      requests.push({ space, signal, resolve, reject })
    }),
  }
  const load = vm.runInNewContext(`let worldsRequest = null;\n${loadSource}\n;loadWorlds`, context)
  return { context, requests, load }
}

test('late response from previous space cannot replace the current list', async () => {
  const f = fixture()
  const oldRequest = f.load()
  f.context.props.spaceName = 'newspace'
  const newRequest = f.load()
  assert.equal(f.requests[0].signal.aborted, true)
  f.requests[1].resolve({ items: [{ id: 'new-world' }], profile: { ownerName: 'New owner' } })
  await newRequest
  f.requests[0].resolve({ items: [{ id: 'old-world' }], profile: { ownerName: 'Old owner' } })
  await oldRequest
  assert.equal(f.context.galleryItems.value[0].id, 'new-world')
  assert.equal(f.context.galleryProfile.value.ownerName, 'New owner')
  assert.equal(f.context.isLoading.value, false)
})

test('a stale rejection cannot hide loading or overwrite the current error', async () => {
  const f = fixture()
  const oldRequest = f.load()
  const newRequest = f.load()
  f.requests[0].reject(new Error('stale failure'))
  await oldRequest
  assert.equal(f.context.isLoading.value, true)
  assert.equal(f.context.loadError.value, '')
  f.requests[1].reject(new Error('current failure'))
  await newRequest
  assert.equal(f.context.loadError.value, 'current failure')
  assert.equal(f.context.isLoading.value, false)
})
