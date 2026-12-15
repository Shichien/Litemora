/* eslint-disable test/no-import-node-test */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import * as THREE from 'three'
import { applySkin } from '../src/js/components/player-skin.js'
import { ANIMATION_BUTTONS } from '../src/js/config/skin-config.js'
import { AnimationClips } from '../src/js/world/player/animation-config.js'
import { resolveDirectionInput } from '../src/js/world/player/input-resolver.js'

test('ZXCV input cases, state and player-action events are removed; Shift still sneaks', async () => {
  const inputSource = await readFile(new URL('../src/js/utils/input/input.js', import.meta.url), 'utf8')
  const playerSource = await readFile(new URL('../src/js/world/player/player.js', import.meta.url), 'utf8')
  const hudSource = await readFile(new URL('../src/vue/components/hud/KeyFeedbackPanel.vue', import.meta.url), 'utf8')
  const shortcutKeys = inputSource.match(/const GAMEPLAY_SHORTCUT_KEYS = new Set\(\[([\s\S]*?)\]\)/)?.[1] || ''

  for (const key of ['z', 'x', 'c', 'v']) {
    assert.doesNotMatch(inputSource, new RegExp(`case '${key}'`))
    assert.doesNotMatch(inputSource, new RegExp(`\\b${key}: false`))
    assert.doesNotMatch(shortcutKeys, new RegExp(`'${key}'`))
    assert.doesNotMatch(hudSource, new RegExp(`grid-area: ${key}\\b`))
  }
  assert.doesNotMatch(playerSource, /input:punch_straight|input:punch_hook|input:block/)

  const keys = { shift: true, forward: false, backward: false, left: false, right: false }
  assert.equal(resolveDirectionInput(keys).resolvedInput.sneak, true)
  keys.shift = false
  assert.equal(resolveDirectionInput(keys).resolvedInput.sneak, false)
})

test('character skin textures use Minecraft pixel filtering and update both material layers', () => {
  const texture = new THREE.Texture()
  const model = new THREE.Group()
  const meshes = [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()].map(material => new THREE.Mesh(new THREE.BoxGeometry(), material))
  meshes.forEach(mesh => model.add(mesh))

  applySkin(model, texture)

  assert.ok(meshes.every(mesh => mesh.material.map === texture))
  assert.equal(texture.flipY, false)
  assert.equal(texture.colorSpace, THREE.SRGBColorSpace)
  assert.equal(texture.magFilter, THREE.NearestFilter)
  assert.equal(texture.minFilter, THREE.NearestMipmapNearestFilter)
})

test('the mining preview uses the action clip available in the character model', () => {
  assert.equal(AnimationClips.MINE, 'quick_combo_punch')
  assert.equal(ANIMATION_BUTTONS.find(button => button.id === 'mine').clip, AnimationClips.MINE)
})
