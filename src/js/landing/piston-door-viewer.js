import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { resolvePublicAssetUrl } from '../utils/public-asset-url.js'
import { setOverworld } from './piston-door-overworld.js'
import { createDoorPlayback } from './piston-door-playback.js'

/**
 * A self-contained homepage viewer. modelUrl accepts a baked GLB, or JSON:
 * { modelUrl:'door.glb', duration:700,
 *   frames:{closed:{block_0_0_0:[0,0,0]},open:{block_0_0_0:[0,1,0]}} }
 * GLB nodes can instead carry extras.openPosition:[x,y,z].
 * Callbacks are asynchronous; controls are available immediately, even loading.
 */
export function createPistonDoorViewer(host, { modelUrl = '/homepage/piston-door-56.glb', transparent = false, overworld = false, onReady, onError, onToggle } = {}) {
  let disposed = false
  let renderer
  let controls
  let observer
  let raf = 0
  let scene
  let camera
  let root
  const levers = new Map()
  const leverBounds = new THREE.Box3()
  const hitPoint = new THREE.Vector3()
  let press = null
  const raycaster = new THREE.Raycaster()
  const pointer = new THREE.Vector2()
  let desiredOpen = false
  let progress = 0
  let duration = 700
  let lastTime = null
  let loaded = false
  let visible = true
  const controller = new AbortController()
  const tracks = []
  const endpoints = {}
  let playback = null
  let playbackClock = null
  const playbackNodes = []
  let appliedFrame = null
  function applyPlayback() {
    if (!playback)
      return
    const { track, tick, frame } = playbackClock
    if (frame !== appliedFrame) {
      appliedFrame = frame
      const active = new Set(frame.nodes)
      for (let i = 0; i < playbackNodes.length; i++) {
        if (playbackNodes[i])
          playbackNodes[i].visible = active.has(i)
      }
    }
    for (const motion of track.motions) {
      const node = playbackNodes[motion.node]
      const shortNode = playbackNodes[motion.shortNode]
      const baseNode = playbackNodes[motion.baseNode]
      const active = tick >= motion.startTick && tick < motion.endTick
      const t = THREE.MathUtils.clamp((tick - motion.startTick) / (motion.endTick - motion.startTick), 0, 1)
      // Vanilla uses a short rod in the first half of extension and the second
      // half of retraction. A retracting source piston keeps its base stationary.
      const short = motion.retracting ? t >= 0.5 : t <= 0.5
      node.visible = active && (!shortNode || !short)
      if (shortNode)
        shortNode.visible = active && short
      if (baseNode)
        baseNode.visible = active
      const movingNode = shortNode && short ? shortNode : node
      if (active) {
        movingNode.position.set(
          THREE.MathUtils.lerp(motion.source[0], motion.position[0], t),
          THREE.MathUtils.lerp(motion.source[1], motion.position[1], t),
          THREE.MathUtils.lerp(motion.source[2], motion.position[2], t),
        )
      }
    }
  }

  const resources = new Set()
  const readyTextures = new Set()
  const loader = new GLTFLoader()

  function remember(object) {
    object.traverse((node) => {
      if (node.geometry)
        resources.add(node.geometry)
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        if (!material)
          continue
        resources.add(material)
        for (const value of Object.values(material)) {
          if (value?.isTexture)
            readyTextures.add(value)
        }
      }
    })
  }

  async function loadMesh(asset) {
    const response = await fetch(asset, { signal: controller.signal })
    if (!response.ok)
      throw new Error(`模型加载失败（HTTP ${response.status}）`)
    const bytes = await response.arrayBuffer()
    controller.signal.throwIfAborted()
    const model = await loader.parseAsync(bytes, new URL('.', response.url).href)
    remember(model.scene)
    if (disposed)
      release()
    return model.scene
  }

  async function loadWorld() {
    const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js')
    loader.setMeshoptDecoder(MeshoptDecoder)
    return loadMesh(resolvePublicAssetUrl('homepage/overlook.glb'))
  }

  // Use the combined extent of both poses so the handle can be flipped back
  // with a second click in the same place. Hidden replay frames cannot occlude it.
  function hitsLever(event) {
    if (!loaded || !levers.size)
      return false
    const rect = renderer.domElement.getBoundingClientRect()
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
    raycaster.setFromCamera(pointer, camera)
    if (!raycaster.ray.intersectBox(leverBounds, hitPoint))
      return false
    const meshes = []
    root.traverseVisible((node) => {
      if (node.isMesh)
        meshes.push(node)
    })
    const first = raycaster.intersectObjects(meshes, false)[0]
    return !first || first.distance >= raycaster.ray.origin.distanceTo(hitPoint)
  }

  function handlePointerDown(event) {
    press = event.isPrimary && event.button === 0 && hitsLever(event)
      ? new THREE.Vector2(event.clientX, event.clientY)
      : null
  }

  function handlePointerMove(event) {
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 5)
      press = null
    renderer.domElement.style.cursor = !event.buttons && hitsLever(event) ? 'pointer' : ''
  }

  function handlePointerUp(event) {
    if (press && event.isPrimary && event.button === 0 && hitsLever(event))
      onToggle?.()
    press = null
  }

  function release() {
    for (const value of resources) value.dispose()
    for (const texture of readyTextures) {
      texture.dispose()
      texture.source?.data?.close?.()
    }
    resources.clear()
    readyTextures.clear()
  }
  function draw() {
    if (disposed || !loaded || !visible)
      return
    renderer.render(scene, camera)
  }
  function schedule() {
    if (!disposed && visible && !raf)
      raf = requestAnimationFrame(tick)
  }
  function tick(time) {
    raf = 0
    if (disposed || !visible)
      return
    const delta = lastTime === null ? 0 : time - lastTime
    lastTime = time
    const goal = desiredOpen ? 1 : 0
    let moving = false
    if (playbackClock) {
      playbackClock.advance(delta)
      applyPlayback()
      moving = playbackClock.moving
    }
    else if (Math.abs(goal - progress) > 0.0001) {
      moving = true
      progress = THREE.MathUtils.clamp(progress + (desiredOpen ? 1 : -1) * delta / duration, 0, 1)
      const blend = progress * progress * (3 - 2 * progress)
      for (const track of tracks) track.node.position.lerpVectors(track.closed, track.open, blend)
      // Endpoint snapshots preserve actual block-state changes (piston heads,
      // powered textures, disappearing blocks). Match them at the halfway tick.
      if (endpoints.closed)
        endpoints.closed.visible = progress < 0.5
      if (endpoints.open)
        endpoints.open.visible = progress >= 0.5
      applyPlayback()
    }
    draw()
    if (moving)
      schedule()
    else lastTime = null
  }
  function resize() {
    if (disposed || !renderer)
      return
    const width = Math.max(1, host.clientWidth)
    const height = Math.max(1, host.clientHeight)
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    if (overworld) {
      // Widen the vertical view only when the portrait frame would crop the door.
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(Math.PI / 8) / Math.min(1, camera.aspect / 0.85)))
    }
    camera.updateProjectionMatrix()
    schedule()
  }
  function handleZoomKey(event) {
    if (!loaded || event.ctrlKey || event.metaKey)
      return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (!event.repeat)
        onToggle?.()
      return
    }
    if (!['+', '=', '-'].includes(event.key))
      return
    event.preventDefault()
    const factor = event.key === '-' ? 1 / 1.2 : 1.2
    const offset = camera.position.clone().sub(controls.target)
    offset.setLength(THREE.MathUtils.clamp(offset.length() / factor, controls.minDistance, controls.maxDistance))
    camera.position.copy(controls.target).add(offset)
    controls.update()
    schedule()
  }
  function setOpen(value) {
    desiredOpen = Boolean(value)
    playbackClock?.request(desiredOpen)
    // In the recording, powering the support block closes the door.
    for (const [powered, lever] of levers)
      lever.visible = powered === !desiredOpen
    renderer?.domElement.setAttribute('aria-pressed', String(desiredOpen))
    renderer?.domElement.setAttribute('aria-label', desiredOpen
      ? '关闭活塞门；点击顶部侧面的拉杆，拖动旋转，滚轮、双指或加减键缩放'
      : '打开活塞门；点击顶部侧面的拉杆，拖动旋转，滚轮、双指或加减键缩放')
    schedule()
  }
  function onVisibility() {
    visible = !document.hidden
    if (visible) {
      lastTime = null
      schedule()
    }
  }
  function dispose() {
    if (disposed)
      return
    disposed = true
    controller.abort()
    cancelAnimationFrame(raf)
    observer?.disconnect()
    controls?.dispose()
    document.removeEventListener('visibilitychange', onVisibility)
    release()
    renderer?.dispose()
    renderer?.domElement.remove()
    root?.clear()
  }

  // Initialization errors reach onError instead of escaping Vue's lifecycle.
  void (async () => {
    try {
      if (!host?.appendChild)
        throw new Error('A viewer host element is required')
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' })
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75))
      renderer.outputColorSpace = THREE.SRGBColorSpace
      renderer.shadowMap.enabled = true
      renderer.shadowMap.type = THREE.PCFSoftShadowMap
      renderer.setClearColor(0x081219, transparent ? 0 : 1)
      renderer.domElement.tabIndex = 0
      renderer.domElement.setAttribute('role', 'button')
      renderer.domElement.setAttribute('aria-pressed', 'false')
      renderer.domElement.setAttribute('aria-label', '打开活塞门；点击顶部侧面的拉杆，拖动旋转，滚轮、双指或加减键缩放')
      renderer.domElement.addEventListener('keydown', handleZoomKey, { signal: controller.signal })
      renderer.domElement.addEventListener('pointerdown', handlePointerDown, { signal: controller.signal })
      renderer.domElement.addEventListener('pointermove', handlePointerMove, { signal: controller.signal })
      renderer.domElement.addEventListener('pointerup', handlePointerUp, { signal: controller.signal })
      renderer.domElement.addEventListener('pointercancel', () => {
        press = null
      }, { signal: controller.signal })
      renderer.domElement.addEventListener('pointerleave', () => {
        renderer.domElement.style.cursor = ''
      }, { signal: controller.signal })
      host.appendChild(renderer.domElement)
      scene = new THREE.Scene()
      camera = new THREE.PerspectiveCamera(35, 1, 0.1, 200)
      scene.add(new THREE.HemisphereLight(0xE8F0FF, 0x4A3B34, 1.35))
      const fill = new THREE.DirectionalLight(0xFFF1DC, 0.85)
      fill.position.set(8, 5, -3)
      scene.add(fill)
      const sun = new THREE.DirectionalLight(0xFFFFFF, 2.1)
      sun.position.set(-5, 10, 8)
      sun.castShadow = true
      sun.shadow.mapSize.set(1024, 1024)
      sun.shadow.camera.left = -12
      sun.shadow.camera.right = 12
      sun.shadow.camera.top = 12
      sun.shadow.camera.bottom = -12
      sun.shadow.camera.far = 40
      sun.shadow.bias = -0.0002
      sun.shadow.radius = 4
      sun.shadow.camera.updateProjectionMatrix()
      scene.add(sun)
      controls = new OrbitControls(camera, renderer.domElement)
      controls.enablePan = false
      controls.mouseButtons.RIGHT = THREE.MOUSE.ROTATE
      controls.addEventListener('change', schedule)
      observer = new ResizeObserver(resize)
      observer.observe(host)
      document.addEventListener('visibilitychange', onVisibility)
      let metadata = null
      let url = new URL(modelUrl, document.baseURI)
      if (/\.json$/i.test(url.pathname)) {
        const response = await fetch(url, { signal: controller.signal })
        if (!response.ok)
          throw new Error(`模型数据加载失败（HTTP ${response.status}）`)
        metadata = await response.json()
        url = new URL(metadata.modelUrl, url)
      }
      const [door, terrain] = await Promise.all([loadMesh(url), overworld && loadWorld()])
      if (disposed)
        return
      root = door
      playback = root.userData.playback || null
      if (playback)
        playbackClock = createDoorPlayback(playback)
      duration = Math.max(1, Number(metadata?.duration || root.userData.duration) || 700)
      root.traverse((node) => {
        if (node.name.startsWith('input_lever_')) {
          levers.set(node.userData.blockState.includes('powered=true'), node)
          leverBounds.expandByObject(node)
        }
        if (node.name.startsWith('frameblock_'))
          playbackNodes[Number(node.name.slice(11))] = node
        const state = node.userData.endpoint
        if (state === 'open' || state === 'closed')
          endpoints[state] = node
        const open = metadata?.frames?.open?.[node.name] || node.userData.openPosition
        const closed = metadata?.frames?.closed?.[node.name] || node.position.toArray()
        if (Array.isArray(open) && open.length === 3)
          tracks.push({ node, closed: new THREE.Vector3(...closed), open: new THREE.Vector3(...open) })
        if (node.isMesh) {
          node.frustumCulled = false
          node.castShadow = true
          node.receiveShadow = true
        }
        const materials = Array.isArray(node.material) ? node.material : [node.material]
        for (const material of materials) {
          if (material?.map) {
            // GLTFLoader disables mip generation for NEAREST-only GLB samplers.
            // Explicitly enable it before selecting mip filtering, and preserve
            // thin wire detail on oblique faces with anisotropic sampling.
            material.map.generateMipmaps = true
            material.map.magFilter = THREE.NearestFilter
            material.map.minFilter = THREE.NearestMipmapLinearFilter
            material.map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
            material.map.needsUpdate = true
          }
        }
      })
      if (endpoints.open)
        endpoints.open.visible = false
      scene.add(root)
      // Keep the back of the hit volume flush with the support face.
      leverBounds.max.x += 0.12
      leverBounds.expandByVector(new THREE.Vector3(0, 0.06, 0.25))
      setOpen(desiredOpen)
      const box = new THREE.Box3().setFromObject(root)
      const center = box.getCenter(new THREE.Vector3())
      const size = box.getSize(new THREE.Vector3())
      const radius = Math.max(size.x, size.y, size.z, 1)
      applyPlayback()
      controls.minDistance = radius * 0.65
      camera.far = radius * 20
      if (terrain) {
        const sky = setOverworld(scene, terrain, camera, controls, sun, fill)
        remember(sky)
      }
      else {
        // Standalone transparent previews frame the entire Y/Z face.
        controls.target.copy(center)
        camera.position.copy(center).add(new THREE.Vector3(1.9, 1.25, 1.2).normalize().multiplyScalar(radius * 2.02))
        controls.maxDistance = radius * 5
      }
      controls.update()
      controls.saveState()
      loaded = true
      resize()
      draw()
      schedule()
      onReady?.()
    }
    catch (error) {
      if (disposed || error?.name === 'AbortError')
        return
      dispose()
      onError?.(error)
    }
  })()
  return { dispose, setOpen, resetView: () => controls.reset() }
}
