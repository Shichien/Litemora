import { Buffer } from 'node:buffer'
/**
 * Bake the real Minecraft resource-pack meshes once; no Minecraft renderer ships
 * with the homepage. Requires installed Playwright and Microsoft Edge.
 * node scripts/bake-homepage-door.mjs
 * The default bakes the verified homepage playback from its checked-in JSON.
 * --static omits playback; --simulation file.json selects another verified trace.
 * --input file.litematic / --output file.glb override the source and destination.
 * --browser path/to/chrome selects an installed browser executable.
 * Optional --endpoints file.json: {closed:[{id?,position:[x,y,z],blockState}],
 * open:[...],duration:700}. Endpoint meshes are baked into the same GLB.
 */
import fs from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import { chromium } from 'playwright'
import { parse, simplify } from 'prismarine-nbt'
import { homepageGateScenes } from './homepage-gate-scenes.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const option = (name, fallback) => args.includes(name) ? path.resolve(args[args.indexOf(name) + 1]) : fallback
const input = option('--input', path.join(root, 'public/homepage/piston-door-56.litematic'))
const output = option('--output', path.join(root, 'public/homepage/piston-door-56.glb'))
const endpointPath = option('--endpoints', null)
const homepageTrace = path.join(root, 'public/homepage/piston-door-56-playback.json')
const simulationPath = args.includes('--static') || endpointPath ? null : option('--simulation', homepageTrace)
const closingPath = option('--closing-simulation', null)
const pack = path.join(root, 'public/minecraft-default-pack')
const source = await fs.readFile(input)
const { parsed } = await parse(source)
const nbt = simplify(parsed)
const blocks = []
for (const region of Object.values(nbt.Regions)) {
  const size = ['x', 'y', 'z'].map(axis => Math.abs(region.Size[axis]))
  const origin = ['x', 'y', 'z'].map(axis => region.Position[axis] + Math.min(0, region.Size[axis] + 1))
  const palette = region.BlockStatePalette.map(({ Name, Properties = {} }) => Name + (Object.keys(Properties).length ? `[${Object.keys(Properties).sort().map(key => `${key}=${Properties[key]}`).join(',')}]` : ''))
  const bits = Math.max(2, Math.ceil(Math.log2(palette.length)))
  const mask = (1n << BigInt(bits)) - 1n
  const longs = region.BlockStates.map(value => Array.isArray(value) ? (BigInt(value[0] >>> 0) << 32n) | BigInt(value[1] >>> 0) : BigInt.asUintN(64, BigInt(value)))
  for (let i = 0; i < size[0] * size[1] * size[2]; i++) {
    const bit = i * bits
    const word = Math.floor(bit / 64)
    const offset = bit % 64
    let entry = longs[word] >> BigInt(offset)
    if (offset + bits > 64)
      entry |= longs[word + 1] << BigInt(64 - offset)
    const blockState = palette[Number(entry & mask)]
    if (/^minecraft:(?:air|cave_air|void_air)$/.test(blockState))
      continue
    if (!blockState)
      throw new Error(`Invalid palette index at block ${i}`)
    const position = [i % size[0], Math.floor(i / (size[0] * size[2])), Math.floor(i / size[0]) % size[2]].map((v, j) => v + origin[j])
    blocks.push({ id: `block_${position.join('_')}`, position, blockState })
  }
}
const endpoints = endpointPath ? JSON.parse(await fs.readFile(endpointPath, 'utf8')) : null
let playback = null
const variants = []
if (simulationPath) {
  const unique = new Map()
  const visibleVariant = (position, blockState) => {
    const key = `${position.join(',')}:${blockState}`
    if (!unique.has(key)) {
      unique.set(key, variants.length)
      variants.push({ id: `frameblock_${variants.length}`, position, blockState })
    }
    return unique.get(key)
  }
  function makeTrack(simulation) {
    const state = new Map(simulation.initial.map(([x, y, z, blockState]) => [`${x},${y},${z}`, blockState]))
    const snapshot = tick => ({ tick, nodes: [...state].filter(([, blockState]) => !blockState.startsWith('minecraft:air')).map(([key, blockState]) => visibleVariant(key.split(',').map(Number), blockState)) })
    const frames = [snapshot(0)]
    for (const frame of simulation.frames) {
      if (!frame.changes.length)
        continue
      for (const change of frame.changes) {
        const key = `${change.x},${change.y},${change.z}`
        state.set(key, change.state.startsWith('minecraft:moving_piston') ? 'minecraft:air' : change.state)
      }
      frames.push(snapshot(frame.tick))
    }
    // Settle to the exact exported endpoint, including absent piston heads.
    state.clear()
    for (const [x, y, z, blockState] of simulation.final) state.set(`${x},${y},${z}`, blockState)
    frames.push(snapshot(simulation.totalTicks || frames.at(-1).tick + 1))
    const addVariant = (position, blockState) => {
      const index = variants.length
      variants.push({ id: `frameblock_${index}`, position, blockState })
      return index
    }
    const directions = { down: [0, -1, 0], up: [0, 1, 0], north: [0, 0, -1], south: [0, 0, 1], west: [-1, 0, 0], east: [1, 0, 0] }
    const motions = (simulation.motions || []).filter(motion => motion.state !== 'minecraft:air').map((motion) => {
      const retracting = motion.cause === 'piston_retracting_base'
      const facing = directions[motion.facing]
      const position = motion.position
      const source = retracting ? position.map((value, axis) => value + facing[axis]) : motion.source || position
      const state = retracting
        ? `minecraft:piston_head[facing=${motion.facing},short=false,type=${motion.state.startsWith('minecraft:sticky_piston') ? 'sticky' : 'normal'}]`
        : motion.state
      const node = addVariant(position, state)
      const result = { node, startTick: motion.startTick, endTick: motion.endTick, source, position }
      if (state.startsWith('minecraft:piston_head[')) {
        result.shortNode = addVariant(position, state.replace('short=false', 'short=true'))
        result.retracting = retracting
      }
      if (retracting)
        result.baseNode = addVariant(position, motion.state.replace('extended=false', 'extended=true'))
      return result
    })
    return { frames, motions, totalTicks: simulation.totalTicks || frames.at(-1).tick }
  }
  const data = JSON.parse(await fs.readFile(simulationPath, 'utf8'))
  playback = { open: makeTrack(data.sequences?.open || data), closed: data.sequences?.close ? makeTrack(data.sequences.close) : closingPath ? makeTrack(JSON.parse(await fs.readFile(closingPath, 'utf8'))) : null }
}
// The two external lever poses are separate from the recorded door frames.
// The closing trace powers the east face of the concrete at (0, 7, 2).
const controls = simulationPath === homepageTrace
  ? [false, true].map(powered => ({
      id: `input_lever_${powered}`,
      position: [1, 7, 2],
      blockState: `minecraft:lever[face=wall,facing=east,powered=${powered}]`,
    }))
  : []
// Orthographic icons share the door's original Minecraft block models.
const markers = (controls.length ? [false, true] : []).flatMap((lit) => {
  const suffix = lit ? '-on' : ''
  const block = (blockState, y = 0, z = 0) => ({ position: [0, y, z], blockState: `minecraft:${blockState}` })
  // The repeater faces its input. Bake the three directions from the same
  // camera so the top surface, support block and shadows stay upright.
  const repeater = (direction, facing) => ({
    name: `redstone-repeater${direction}${suffix}`,
    parts: [block('polished_andesite'), block(`repeater[delay=1,facing=${facing},locked=false,powered=${lit}]`, 1)],
  })
  return [
    { name: `redstone-gate${suffix}`, parts: [block('polished_andesite'), block(`redstone_wall_torch[facing=south,lit=${lit}]`, 0, 1)] },
    { name: `redstone-lamp${suffix}`, parts: [block(`redstone_lamp[lit=${lit}]`)] },
    { name: `redstone-lever${suffix}`, parts: [block(`lever[face=floor,facing=south,powered=${lit}]`)] },
    repeater('', 'west'),
    repeater('-left', 'east'),
    repeater('-down', 'north'),
  ]
})
if (controls.length)
  markers.push(...homepageGateScenes())
// Separate large illustration for the lamp switch. Use the same pack and
// block coordinates for both states so the lever pivots in place.
if (controls.length) {
  for (const powered of [false, true]) {
    const parts = []
    const put = (x, y, z, state) => parts.push({ position: [x, y, z], blockState: `minecraft:${state}` })
    for (let x = 0; x < 4; x++) {
      for (let z = 0; z < 2; z++)
        put(x, 0, z, z === 0 ? 'polished_deepslate' : 'deepslate_tiles')
    }
    put(0, 1, 0, `lever[face=floor,facing=east,powered=${powered}]`)
    put(1, 1, 0, `redstone_wire[east=side,north=none,power=${powered ? 15 : 0},south=none,west=side]`)
    put(2, 1, 0, `repeater[delay=1,facing=west,locked=false,powered=${powered}]`)
    put(3, 1, 0, `redstone_lamp[lit=${powered}]`)
    markers.push({ name: `lamp-display${powered ? '-on' : ''}`, parts })
  }
}
const payload = { blocks, endpoints, playback, variants, controls, markers }
// Build a minimal real pack by following model parents and texture references.
const zip = new JSZip()
const seen = new Set()
async function addAsset(relative) {
  if (seen.has(relative))
    return
  seen.add(relative)
  const bytes = await fs.readFile(path.join(pack, relative))
  zip.file(relative, bytes)
  if (!relative.endsWith('.json'))
    return
  const json = JSON.parse(bytes)
  const resolve = (value, kind, extension) => {
    const [namespace, name] = value.includes(':') ? value.split(':') : ['minecraft', value]
    return `assets/${namespace}/${kind}/${name}.${extension}`
  }
  if (json.parent)
    await addAsset(resolve(json.parent, 'models', 'json'))
  for (const texture of Object.values(json.textures || {})) {
    if (!texture.startsWith('#'))
      await addAsset(resolve(texture, 'textures', 'png'))
  }
  async function visit(value) {
    if (!value || typeof value !== 'object')
      return
    if (typeof value.model === 'string')
      await addAsset(resolve(value.model, 'models', 'json'))
    for (const child of Object.values(value)) await visit(child)
  }
  await visit(json.variants)
  await visit(json.multipart)
}
for (const block of [...blocks, ...variants, ...controls, ...markers.flatMap(marker => marker.parts), ...(endpoints?.closed || []), ...(endpoints?.open || [])]) {
  const [namespace, name] = block.blockState.split('[')[0].split(':')
  await addAsset(`assets/${namespace}/blockstates/${name}.json`)
}
zip.file('pack.mcmeta', JSON.stringify({ pack: { pack_format: 34, description: 'Homepage offline bake subset' } }))
const packBytes = await zip.generateAsync({ type: 'nodebuffer' })
const html = `<!doctype html><script src="/node_modules/jszip/dist/jszip.min.js"></script><script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","jszip":"/zip-shim.js"}}</script>`
const server = http.createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, 'http://localhost').pathname
    if (pathname === '/') {
      response.setHeader('Content-Type', 'text/html')
      response.end(html)
      return
    }
    if (pathname === '/favicon.ico') {
      response.writeHead(204).end()
      return
    }
    if (pathname === '/payload.json') {
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify(payload))
      return
    }
    if (pathname === '/pack.zip') {
      response.end(packBytes)
      return
    }
    if (pathname === '/zip-shim.js') {
      response.setHeader('Content-Type', 'text/javascript')
      response.end('export default window.JSZip')
      return
    }
    const target = path.resolve(root, `.${decodeURIComponent(pathname)}`)
    if (!target.startsWith(root + path.sep)) {
      response.writeHead(403).end()
      return
    }
    response.setHeader('Content-Type', target.endsWith('.js') ? 'text/javascript' : 'application/octet-stream')
    response.end(await fs.readFile(target))
  }
  catch { response.writeHead(404).end() }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
let browser
try {
  browser = await chromium.launch({ channel: 'msedge', executablePath: option('--browser', undefined), headless: true })
  const page = await browser.newPage()
  page.on('console', (message) => {
    if (message.type() === 'error')
      console.error(message.text())
  })
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  const result = await page.evaluate(async () => {
    const THREE = await import('/node_modules/three/build/three.module.js')
    const { Cubane } = await import('/node_modules/cubane/dist/cubane.es.js')
    const { GLTFExporter } = await import('/node_modules/three/examples/jsm/exporters/GLTFExporter.js')
    const { blocks, endpoints, playback, variants, controls, markers } = await (await fetch('/payload.json')).json()
    const cubane = new Cubane({ autoRestore: false })
    await cubane.loadPackFromBlob(await (await fetch('/pack.zip')).blob(), 'Homepage real pack subset')
    const scene = new THREE.Scene()
    const bakedStates = new Map()
    const materialCache = new Map()
    async function addBlocks(list, parent) {
      for (const block of list) {
        let prototype = bakedStates.get(block.blockState)
        if (!prototype) {
          prototype = await cubane.getBlockMesh(block.blockState, 'plains', true)
          prototype.traverse((child) => {
            if (!child.isMesh)
              return
            const convert = (material) => {
              if (!materialCache.has(material.uuid)) {
                // This door palette contains only opaque/cutout blocks. Export
                // MASK, not BLEND: transparent sorting can hide thin redstone
                // behind its support block and drops alphaTest during export.
                materialCache.set(material.uuid, new THREE.MeshStandardMaterial({
                  map: material.map,
                  color: material.color,
                  transparent: false,
                  opacity: material.opacity,
                  alphaTest: material.alphaTest || 0.1,
                  side: material.side,
                  roughness: 1,
                  metalness: 0,
                  vertexColors: material.vertexColors,
                }))
              }
              return materialCache.get(material.uuid)
            }
            child.material = Array.isArray(child.material) ? child.material.map(convert) : convert(child.material)
          })
          bakedStates.set(block.blockState, prototype)
        }
        const group = new THREE.Group()
        group.name = block.id || `block_${block.position.join('_')}`
        group.position.fromArray(block.position)
        group.userData = { blockState: block.blockState }
        if (block.openPosition)
          group.userData.openPosition = block.openPosition
        group.add(prototype.clone(true))
        parent.add(group)
      }
    }
    if (playback) {
      await addBlocks(variants, scene)
      await addBlocks(controls, scene)
      scene.userData.playback = playback
      scene.userData.duration = Math.max(700, playback.open.totalTicks * 50)
    }
    else if (endpoints) {
      for (const state of ['closed', 'open']) {
        const group = new THREE.Group()
        group.name = `endpoint_${state}`
        group.userData.endpoint = state
        await addBlocks(endpoints[state], group)
        scene.add(group)
      }
      scene.userData.duration = endpoints.duration || 700
      scene.userData.endpointAnimation = true
    }
    else {
      await addBlocks(blocks, scene)
    }
    scene.updateMatrixWorld(true)
    const buffer = await new GLTFExporter().parseAsync(scene, { binary: true, onlyVisible: false })
    const bytes = new Uint8Array(buffer)
    let binary = ''
    for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384))
    const states = bakedStates.size
    const sprites = {}
    if (markers.length) {
      const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true })
      renderer.setSize(192, 192)
      const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 12)
      camera.up.set(0, 0, -1)
      camera.position.set(3.6, 6, 1.2)
      for (const { name, parts, width } of markers) {
        const marker = new THREE.Scene()
        const key = new THREE.DirectionalLight(0xFFF5E7, 1.5)
        key.position.set(-4, 7, 1)
        const fill = new THREE.HemisphereLight(0xFFFFFF, 0x988581, 1.45)
        marker.add(key, fill)
        await addBlocks(parts, marker)
        const torch = marker.getObjectByName('block_0_0_1')
        if (torch && !name.startsWith('lamp-display')) {
          const mount = new THREE.Vector3(0, 3.5 / 16 - 0.5, 0.5)
          torch.scale.setScalar(1.4)
          torch.position.sub(mount).multiplyScalar(torch.scale.x).add(mount)
        }
        if (name === 'redstone-gate-on') {
          const glow = new THREE.PointLight(0xFF310B, 0.65, 1.3)
          glow.position.set(0, 0.36, 1.05)
          marker.add(glow)
        }
        if (name.startsWith('lamp-display')) {
          renderer.setSize(960, 600)
          const view = new THREE.OrthographicCamera(-3.2, 3.2, 2, -2, 0.1, 30)
          view.position.set(-3.6, 5.2, 8.4)
          view.lookAt(1.5, 0.52, 0.5)
          key.position.set(-3, 6, 5)
          key.intensity = 2.2
          if (name.endsWith('-on')) {
            const glow = new THREE.PointLight(0xFFAB49, 3, 3)
            glow.position.set(2.6, 1.65, 1.3)
            marker.add(glow)
            marker.getObjectByName('block_3_1_0').traverse((node) => {
              if (!node.isMesh)
                return
              node.material = node.material.clone()
              node.material.emissiveMap = node.material.map
              node.material.emissive.set(0xFFDA94)
            })
          }
          renderer.render(marker, view)
        }
        else if (width) {
          renderer.setSize(width * 48, 264)
          const gateCamera = new THREE.OrthographicCamera(-width / 2, width / 2, 2.75, -2.75, 0.1, 30)
          const surface = 0.5 + 0.25 / 16
          const center = (width - 1) / 2
          gateCamera.position.set(center, 7 + surface, 4.4)
          gateCamera.lookAt(center, surface, 0)
          renderer.render(marker, gateCamera)
        }
        else if (name.startsWith('redstone-repeater')) {
          const view = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 15)
          view.position.set(2.3, 6.5, 4.4)
          view.lookAt(0, 0.15, 0)
          key.position.set(-4, 7, 3)
          fill.intensity = 1.05
          if (name.endsWith('-on')) {
            const glow = new THREE.PointLight(0xFF3010, 0.25, 1.2)
            glow.position.set(0, 1.05, 0)
            marker.add(glow)
          }
          renderer.render(marker, view)
        }
        else {
          const lever = name.startsWith('redstone-lever')
          camera.zoom = lever ? 2.7 : 1
          camera.updateProjectionMatrix()
          camera.lookAt(0, lever ? -0.25 : 0, 0)
          renderer.render(marker, camera)
        }
        sprites[name] = renderer.domElement.toDataURL().split(',')[1]
      }
      renderer.dispose()
    }
    cubane.dispose()
    return { base64: btoa(binary), blocks: blocks.length, states, sprites }
  })
  await fs.mkdir(path.dirname(output), { recursive: true })
  for (const [name, image] of Object.entries(result.sprites))
    await fs.writeFile(path.join(path.dirname(output), `${name}.png`), Buffer.from(image, 'base64'))
  const bytes = Buffer.from(result.base64, 'base64')
  await fs.writeFile(output, bytes)
  const report = { source: path.relative(root, input).replaceAll('\\', '/'), resourcePack: 'public/minecraft-default-pack', blockCount: result.blocks, uniqueBlockStates: result.states, bytes: bytes.length, endpointAnimation: Boolean(endpoints || playback), playbackSource: simulationPath ? path.relative(root, simulationPath).replaceAll('\\', '/') : null, motionCount: playback ? playback.open.motions.length + (playback.closed?.motions.length || 0) : 0 }
  await fs.writeFile(output.replace(/\.glb$/, '.bake.json'), `${JSON.stringify(report, null, 2)}\n`)
  console.log(JSON.stringify({ output: path.relative(root, output), ...report }, null, 2))
}
finally {
  await browser?.close()
  await new Promise(resolve => server.close(resolve))
}
