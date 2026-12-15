import { useSettingsStore } from '../../pinia/settingsStore.js'
import { useUiStore } from '../../pinia/uiStore.js'
import { loadAdminAuthSession } from '../auth/admin-auth.js'
import CameraRig from '../camera/camera-rig.js'
import {
  CHUNK_BASIC_CONFIG,
} from '../config/chunk-config.js'
import { INTERACTION_CONFIG } from '../config/interaction-config.js'
import Experience from '../experience.js'
import { fetchGalleryItem, fetchGalleryItemSource } from '../gallery/gallery-api.js'
import BlockBreakParticles from '../interaction/block-break-particles.js'
import BlockInteractionManager from '../interaction/block-interaction-manager.js'
import BlockMiningController from '../interaction/block-mining-controller.js'
import BlockMiningOverlay from '../interaction/block-mining-overlay.js'
import BlockRaycaster from '../interaction/block-raycaster.js'
import BlockSelectionHelper from '../interaction/block-selection-helper.js'
import ItemPickupAnimator from '../interaction/item-pickup-animator.js'
import emitter from '../utils/event/event-bus.js'
import { navigateToUrl } from '../utils/navigation.js'
import { buildProjectionSpawnPointFromPreview } from '../utils/projection-spawn.js'
import { readSharedPosition } from '../utils/share-position.js'
import { buildSpaceScopedKey, getActiveProjectionId, getActiveSpaceName } from '../utils/space-context.js'
import {
  loadBackendWorldConfig,
  loadBackendWorldConfigRecord,
  normalizeBackendWorldConfig,
  saveAdminWorldConfig,
  saveBackendWorldConfigRemote,
} from './backend-world-config.js'
import Environment from './environment.js'
import Player from './player/player.js'
import PortalLinkController from './portal-link-controller.js'
import RedstoneReplayController, { resolveRedstoneReplayUrl } from './redstone-replay-controller.js'
import { loadRedstoneReplayTimeline } from './redstone-replay-loader.js'
import { normalizeRedstoneSwitch } from './redstone-sim/switch-recorder.js'
import { simulateSwitchReplay } from './redstone-sim/switch-sim-loader.js'
import ChunkManager from './terrain/chunk-manager.js'
import MinecraftSchematicRenderLayer from './terrain/minecraft-schematic-render-layer.js'
import schematicService from './terrain/schematic-service.js'
import WorldStatePersistence, { hasSchematicBlockContent, hasSnapshotContent } from './world-state-persistence.js'

const WORLD_DEBUG_ENABLED = import.meta.env.DEV
  && typeof window !== 'undefined'
  && new URLSearchParams(window.location.search).has('world-debug')

function debugWorld(...args) {
  if (WORLD_DEBUG_ENABLED) {
    console.debug(...args)
  }
}

function decodeBase64ToArrayBuffer(base64Text = '') {
  const binary = atob(String(base64Text || ''))
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes.buffer
}

function normalizeRuntimeOffset(offset = {}) {
  return {
    x: Math.floor(Number(offset.x || 0)),
    y: Math.floor(Number(offset.y || 0)),
    z: Math.floor(Number(offset.z || 0)),
  }
}

function buildRuntimeBufferSignature(buffer = null) {
  if (!(buffer instanceof ArrayBuffer)) {
    return ''
  }

  const bytes = new Uint8Array(buffer, 0, Math.min(32, buffer.byteLength))
  return `${buffer.byteLength}:${Array.from(bytes).join(',')}`
}

function createRuntimeRenderSource(buffer, options = {}) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength <= 0) {
    return null
  }

  const name = String(options.name || 'runtime-schematic').trim()
  const blockCount = Math.max(0, Math.round(Number(options.blockCount || 0)))
  return {
    id: [
      String(options.id || ''),
      name,
      buildRuntimeBufferSignature(buffer),
    ].join(':'),
    name,
    buffer,
    offset: normalizeRuntimeOffset(options.offset),
    blockCount,
  }
}

function getRuntimeRenderBlockCount(runtimeSource = null) {
  const blockCount = Number(runtimeSource?.blockCount || 0)
  return Number.isFinite(blockCount) && blockCount > 0
    ? Math.round(blockCount)
    : 0
}

function getProjectionPreviewMetadata(item = null) {
  const schematic = item?.schematic && typeof item.schematic === 'object'
    ? item.schematic
    : null
  const previewModel = item?.previewModel && typeof item.previewModel === 'object'
    ? item.previewModel
    : null
  const preview = item?.preview && typeof item.preview === 'object'
    ? item.preview
    : null
  const bounds = preview?.bounds || previewModel?.bounds || schematic?.bounds || null
  const blockCount = Math.max(
    0,
    Math.round(Number(preview?.totalSolidBlocks || 0)),
    Math.round(Number(previewModel?.totalSolidBlocks || previewModel?.blockCount || 0)),
    Math.round(Number(schematic?.blockCount || 0)),
  )

  if (!bounds && blockCount <= 0) {
    return null
  }

  return {
    name: String(schematic?.name || previewModel?.name || item?.title || ''),
    author: String(schematic?.author || previewModel?.author || ''),
    size: schematic?.size || previewModel?.size || null,
    regionCount: Math.max(0, Math.round(Number(schematic?.regionCount || previewModel?.regionCount || 0))),
    blockCount,
    yStats: schematic?.yStats || previewModel?.yStats || null,
    bounds,
  }
}

function attachRuntimePreviewStats(runtimeSource = null, preview = null) {
  if (!runtimeSource) {
    return null
  }

  return {
    ...runtimeSource,
    preview,
    blockCount: Math.max(
      getRuntimeRenderBlockCount(runtimeSource),
      Math.max(0, Math.round(Number(preview?.blockCount || 0))),
    ),
  }
}

function hasSpawnPoint(config = null) {
  const spawnPoint = config?.player?.spawnPoint
  return Number.isFinite(Number(spawnPoint?.x))
    && Number.isFinite(Number(spawnPoint?.y))
    && Number.isFinite(Number(spawnPoint?.z))
}

function isSpawnPointNearProjectionBounds(spawnPoint = null, preview = null, offset = null, margin = 16) {
  if (!spawnPoint || !preview?.bounds) {
    return false
  }

  const offsetX = Number(offset?.x || 0)
  const offsetY = Number(offset?.y || 0)
  const offsetZ = Number(offset?.z || 0)
  const safeMargin = Math.max(0, Number(margin) || 0)
  const minX = Number(preview.bounds.minX) + offsetX - safeMargin
  const maxX = Number(preview.bounds.maxX) + offsetX + safeMargin
  const minY = Number(preview.bounds.minY) + offsetY - safeMargin
  const maxY = Number(preview.bounds.maxY) + offsetY + safeMargin + 8
  const minZ = Number(preview.bounds.minZ) + offsetZ - safeMargin
  const maxZ = Number(preview.bounds.maxZ) + offsetZ + safeMargin

  const x = Number(spawnPoint.x)
  const y = Number(spawnPoint.y)
  const z = Number(spawnPoint.z)
  return x >= minX && x <= maxX
    && y >= minY && y <= maxY
    && z >= minZ && z <= maxZ
}

function hasProjectionContentSource(projectionContext = null, sharedWorldState = null) {
  if (hasSchematicBlockContent(sharedWorldState)) {
    return true
  }

  const sourceFile = projectionContext?.item?.sourceFile || null
  if (!sourceFile || typeof sourceFile !== 'object') {
    return false
  }

  if (sourceFile.fileBase64) {
    return true
  }

  return !!String(sourceFile.fileName || '').trim()
}

/**
 * World 场景编排器：只负责在 core:ready 后按依赖顺序创建组件、编排 update/destroy。
 * 具体职责见 .agent/skills/vtj-scene-management/SKILL.md
 */
export default class World {
  constructor() {
    this._lifecycle = new AbortController()
    this.experience = new Experience()
    this.scene = this.experience.scene
    this.resources = this.experience.resources
    this.backendConfig = null
    this.backendConfigRecord = null
    this.minecraftSchematicRenderLayer = null
    this.redstoneReplayController = null
    this._minecraftSchematicRuntimeSource = null
    this.activeProjectionContext = null
    this._projectionBootstrapApplied = false
    this._needsMinecraftSchematicRenderLayerRestore = false
    this._minecraftRenderLayerSyncTimer = null
    this._minecraftRenderLayerRestoreTimer = null
    this.isSceneReady = false
    this._worldStatePersistence = new WorldStatePersistence({ debug: debugWorld })
    this._onMinecraftBlockBreakComplete = this._onMinecraftBlockBreakComplete.bind(this)
    this._onMinecraftBlockPlace = this._onMinecraftBlockPlace.bind(this)
    this._onMinecraftBlockUse = this._onMinecraftBlockUse.bind(this)

    emitter.on('game:block-break-complete', this._onMinecraftBlockBreakComplete)
    emitter.on('game:block-place', this._onMinecraftBlockPlace)
    emitter.on('game:block-use', this._onMinecraftBlockUse)

    // Listen for resource loading errors to help diagnose issues
    emitter.on('core:resource-error', (error) => {
      console.error('[World] Resource failed to load:', error.name, '-', error.path, '-', error.message)
    })

    // 场景数据不依赖贴图/模型，构造时就并行发起，和 Resources 的加载重叠
    this._bootstrap = this._startBootstrapPrefetch()

    this._onResourcesReady = async () => {
      emitter.off('core:ready', this._onResourcesReady)
      if (this._lifecycle.signal.aborted)
        return
      const initStartedAt = performance.now()

      try {
        const [projectionContext, backendConfigRecord, sharedWorldState] = await Promise.all([
          this._bootstrap.projectionContext,
          this._bootstrap.backendConfigRecord,
          this._bootstrap.sharedWorldState,
        ])
        this._assertActive()
        this.activeProjectionContext = projectionContext
        this.backendConfigRecord = backendConfigRecord
        this.backendConfig = this.backendConfigRecord.config

        await this._initTerrain(this.backendConfig, sharedWorldState)
        this._assertActive()
        this.backendConfig = await this._ensureProjectionWorldInitialized(sharedWorldState, this.backendConfig)
        this._assertActive()

        this._initPlayerAndCamera()
        this._initEnvironment()
        this._initBlockInteraction()
        this._initEffects()
        this._setupSettingsListeners()
        await this._applyBackendRuntimeConfig(this.backendConfig, { movePlayer: true })
        this._assertActive()
        this._applySharedPosition()
        this.redstoneReplayController = new RedstoneReplayController({ world: this })
        await this.redstoneReplayController.initialize()
        this._assertActive()

        this.isSceneReady = true
        emitter.emit('world:scene-ready', {
          projectionId: this.activeProjectionContext?.projectionId || '',
          bootstrapApplied: this._projectionBootstrapApplied,
        })

        if (this._needsMinecraftSchematicRenderLayerRestore || !this._projectionBootstrapApplied) {
          this._scheduleInitialMinecraftSchematicRenderLayerRestore()
        }

        debugWorld('[World] Scene ready', {
          projectionId: this.activeProjectionContext?.projectionId || '',
          bootstrapApplied: this._projectionBootstrapApplied,
          deferredRenderLayerRestore: this._needsMinecraftSchematicRenderLayerRestore || !this._projectionBootstrapApplied,
          elapsedMs: Number((performance.now() - initStartedAt).toFixed(2)),
        })
      }
      catch (error) {
        if (this._lifecycle.signal.aborted)
          return
        console.error('[World] Failed to initialize scene:', error)
        emitter.emit('projection:bootstrap-error', {
          spaceName: this.activeProjectionContext?.spaceName || getActiveSpaceName(),
          projectionId: this.activeProjectionContext?.projectionId || getActiveProjectionId(),
          error: error?.message || 'world_scene_init_failed',
        })
      }
    }
    emitter.on('core:ready', this._onResourcesReady)

    emitter.on('backend:config-updated', async (config) => {
      try {
        this.backendConfig = config
        await this._applyBackendRuntimeConfig(config, { movePlayer: false })
        this._assertActive()
      }
      catch (error) {
        if (!this._lifecycle.signal.aborted)
          throw error
      }
    })

    emitter.on('schematic:apply-request', async (payload = {}) => {
      try {
        const result = await this._applySchematicPayload(payload)
        this._assertActive()
        emitter.emit('schematic:apply-result', { ok: true, result })
      }
      catch (error) {
        if (this._lifecycle.signal.aborted)
          return
        emitter.emit('schematic:apply-result', {
          ok: false,
          error: error?.message || 'Unknown schematic apply error',
        })
      }
    })

    emitter.on('minecraft:resource-pack-changed', async () => {
      try {
        this.minecraftSchematicRenderLayer?.invalidateResourcePack?.()
        await this._syncMinecraftSchematicRenderLayer()
        this._assertActive()
      }
      catch (error) {
        if (!this._lifecycle.signal.aborted)
          console.warn('[World] Failed to refresh Minecraft resource pack:', error)
      }
    })
  }

  _assertActive() {
    this._lifecycle.signal.throwIfAborted()
  }

  /**
   * 进入场景时一次性并行发起所有网络读取：
   * 投影元数据 / 世界配置 / 世界状态 互不依赖，同时请求；
   * 原理图源文件和红石回放只依赖元数据（回放还依赖配置），拿到后立即请求；
   * schematic-renderer 的 WASM 和资源包也在这时预热，不再等地形/原理图处理完。
   */
  _startBootstrapPrefetch() {
    // 预取 promise 先挂一个 catch，避免未处理拒绝；真正的消费方仍会 await 并处理错误
    const silence = (promise, label = 'prefetch') => {
      promise.catch((error) => {
        if (!this._lifecycle.signal.aborted)
          console.warn(`[World] Bootstrap ${label} failed:`, error)
      })
      return promise
    }

    const projectionContext = silence(this._loadActiveProjectionContext(), 'projection context')
    const backendConfigRecord = silence(loadBackendWorldConfigRecord('', this._worldStatePersistence.scope), 'world config')
    const sharedWorldState = silence(this._loadSharedWorldState(), 'world state')

    const sourcePayload = silence(projectionContext.then((context) => {
      this._assertActive()
      if (!context?.projectionId || !context?.item?.sourceFile) {
        return null
      }
      this._prewarmMinecraftSchematicRuntime()
      return this._fetchProjectionSourcePayload(context)
    }), 'projection source')

    const replay = silence(Promise.all([projectionContext, backendConfigRecord]).then(([context, record]) => {
      this._assertActive()
      const item = context?.item || null
      if (item?.redstoneReplay && typeof item.redstoneReplay === 'object') {
        return null
      }
      const replayUrl = resolveRedstoneReplayUrl(item, record?.config)
      if (!replayUrl) {
        return null
      }
      // 下载、解压、解析、预处理都在 worker 里，和区块加载并行
      return { url: replayUrl, data: silence(loadRedstoneReplayTimeline(replayUrl), 'redstone replay timeline') }
    }), 'redstone replay')

    // 没有预计算回放、但上传者标记了开关：用原理图源文件在 worker 里现场模拟。
    // 源文件稍后要交给渲染器，这里拷贝一份再转移给 worker。
    const switchSimulation = silence(Promise.all([projectionContext, backendConfigRecord]).then(([context, record]) => {
      this._assertActive()
      const item = context?.item || null
      const switchConfig = normalizeRedstoneSwitch(item?.redstoneSwitch)
      const hasReplay = (item?.redstoneReplay && typeof item.redstoneReplay === 'object')
        || !!resolveRedstoneReplayUrl(item, record?.config)
      if (!switchConfig || hasReplay) {
        return null
      }
      return {
        data: silence(sourcePayload.then((payload) => {
          this._assertActive()
          return simulateSwitchReplay({
            buffer: payload?.buffer instanceof ArrayBuffer ? payload.buffer.slice(0) : null,
            fileName: payload?.fileName || item?.fileName || '',
            ...switchConfig,
            title: item?.title || '',
          })
        }), 'redstone switch simulation'),
      }
    }), 'redstone switch simulation')

    return {
      projectionContext,
      backendConfigRecord,
      sharedWorldState,
      sourcePayload,
      sourceProjectionContext: projectionContext,
      replay,
      switchSimulation,
    }
  }

  _prewarmMinecraftSchematicRuntime() {
    void this._ensureMinecraftSchematicRenderLayer()
      .then((renderLayer) => {
        this._assertActive()
        return renderLayer.prewarmRuntime?.()
      })
      .catch((error) => {
        if (!this._lifecycle.signal.aborted)
          console.warn('[World] Failed to prewarm schematic renderer:', error)
      })
  }

  /** 取用预取的原理图源文件（只用一次，之后释放引用）；上下文不一致时重新请求 */
  async _takeProjectionSourcePayload(projectionContext = this.activeProjectionContext) {
    const bootstrap = this._bootstrap
    if (bootstrap?.sourcePayload) {
      const prefetchedPromise = bootstrap.sourcePayload
      const prefetchedContext = await bootstrap.sourceProjectionContext
      this._assertActive()
      bootstrap.sourcePayload = null
      if (prefetchedContext === projectionContext) {
        const prefetched = await prefetchedPromise.catch(() => null)
        this._assertActive()
        if (prefetched) {
          return prefetched
        }
      }
    }
    return this._fetchProjectionSourcePayload(projectionContext)
  }

  /** 供 RedstoneReplayController 取用预取的回放（URL 一致才复用） */
  takePrefetchedRedstoneReplay(replayUrl) {
    const pending = this._bootstrap?.replay
    if (!pending) {
      return null
    }
    this._bootstrap.replay = null
    return pending.then((entry) => {
      if (entry?.url === replayUrl) {
        return entry.data
      }
      return loadRedstoneReplayTimeline(replayUrl)
    })
  }

  /**
   * 供 RedstoneReplayController 取用浏览器内红石模拟的结果（只取一次）。
   * 投影没有标记开关时返回 null；模拟失败时返回的 promise 会拒绝。
   */
  takeSwitchSimulation() {
    const pending = this._bootstrap?.switchSimulation
    if (!pending) {
      return null
    }
    this._bootstrap.switchSimulation = null
    return pending.then(entry => entry?.data || null)
  }

  async _loadActiveProjectionContext() {
    const spaceName = getActiveSpaceName()
    const projectionId = getActiveProjectionId()
    debugWorld('[World Debug] _loadActiveProjectionContext:', { spaceName, projectionId, pathname: window.location.pathname, search: window.location.search })
    if (!spaceName || !projectionId) {
      debugWorld('[World Debug] _loadActiveProjectionContext returning null: no spaceName or projectionId')
      return null
    }

    try {
      // Guests don't need a session for public projections
      const session = loadAdminAuthSession()
      const payload = await fetchGalleryItem(spaceName, projectionId, session)
      this._assertActive()
      return {
        spaceName,
        projectionId,
        item: payload?.item || null,
      }
    }
    catch (error) {
      if (this._lifecycle.signal.aborted)
        return null
      debugWorld('[World] Failed to load projection metadata:', error)
      emitter.emit('projection:bootstrap-error', {
        spaceName,
        projectionId,
        error: error?.message || 'projection_metadata_load_failed',
      })
      return {
        spaceName,
        projectionId,
        item: null,
      }
    }
  }

  _getProjectionPlacementOffset(projectionContext = this.activeProjectionContext) {
    return {
      x: Number(projectionContext?.item?.placement?.offset?.x || 0),
      y: Number(projectionContext?.item?.placement?.offset?.y || 0),
      z: Number(projectionContext?.item?.placement?.offset?.z || 0),
    }
  }

  async _fetchProjectionSourcePayload(projectionContext = this.activeProjectionContext) {
    const sourceFile = projectionContext?.item?.sourceFile
    if (!projectionContext?.projectionId || !sourceFile) {
      return null
    }

    if (sourceFile.fileBase64) {
      const buffer = decodeBase64ToArrayBuffer(sourceFile.fileBase64)
      return {
        buffer,
        fileName: String(sourceFile.fileName || projectionContext.item?.fileName || 'uploaded.schematic'),
        mimeType: String(sourceFile.mimeType || 'application/octet-stream'),
        size: Math.max(0, Math.round(Number(sourceFile.size || buffer.byteLength || 0))),
      }
    }

    return fetchGalleryItemSource(
      projectionContext.spaceName,
      projectionContext.projectionId,
      loadAdminAuthSession(),
      sourceFile,
    )
  }

  async _prepareProjectionRuntimeRenderSource(projectionContext = this.activeProjectionContext) {
    try {
      const sourcePayload = await this._takeProjectionSourcePayload(projectionContext)
      this._assertActive()
      const sourceName = sourcePayload?.fileName || projectionContext?.item?.fileName || 'projection.schematic'
      const preview = getProjectionPreviewMetadata(projectionContext?.item)
      const runtimeSource = attachRuntimePreviewStats(
        createRuntimeRenderSource(sourcePayload?.buffer, {
          id: projectionContext?.projectionId,
          name: sourceName,
          offset: this._getProjectionPlacementOffset(projectionContext),
          blockCount: preview?.blockCount,
        }),
        preview,
      )

      if (runtimeSource) {
        this._minecraftSchematicRuntimeSource = runtimeSource
      }

      return runtimeSource
    }
    catch (error) {
      this._assertActive()
      console.warn('[World] Failed to prepare projection runtime schematic renderer source:', error)
      return null
    }
  }

  async _ensureProjectionWorldInitialized(sharedWorldState = null, backendConfig = null) {
    const projectionContext = this.activeProjectionContext
    debugWorld('[World Debug] _ensureProjectionWorldInitialized called:', {
      hasProjectionContext: !!projectionContext,
      projectionId: projectionContext?.projectionId,
      hasSharedWorldState: !!sharedWorldState,
      hasSnapshotContent: hasSnapshotContent(sharedWorldState),
      hasSchematicBlockContent: hasSchematicBlockContent(sharedWorldState),
      sharedWorldState: sharedWorldState
        ? {
            modificationsKeys: Object.keys(sharedWorldState.modifications || {}),
            worldStateKeys: sharedWorldState.worldState ? Object.keys(sharedWorldState.worldState) : 'none',
            schematicLayerChunks: sharedWorldState?.worldState?.minecraftSchematicLayer?.chunks ? Object.keys(sharedWorldState.worldState.minecraftSchematicLayer.chunks) : 'none',
          }
        : null,
    })
    if (!projectionContext?.projectionId) {
      debugWorld('[World Debug] Early return: no projectionId')
      return backendConfig
    }

    const hasValidSchematicContent = hasSchematicBlockContent(sharedWorldState)

    if (hasValidSchematicContent) {
      debugWorld('[World Debug] Early return: has valid schematic block content')
      await this._prepareProjectionRuntimeRenderSource(projectionContext)
      this._assertActive()
      return backendConfig
    }

    if (!hasProjectionContentSource(projectionContext, sharedWorldState)) {
      emitter.emit('projection:bootstrap-error', {
        spaceName: projectionContext.spaceName,
        projectionId: projectionContext.projectionId,
        error: 'projection_source_file_missing',
      })
      return backendConfig
    }

    debugWorld('[World Debug] Proceeding to load schematic (no existing schematic content)')

    debugWorld('[World Debug] Parsed projection context item:', projectionContext.item)
    try {
      const sourcePayload = await this._takeProjectionSourcePayload(projectionContext)
      this._assertActive()
      const buffer = sourcePayload?.buffer || null

      if (!(buffer instanceof ArrayBuffer) || buffer.byteLength <= 0) {
        emitter.emit('projection:bootstrap-error', {
          spaceName: projectionContext.spaceName,
          projectionId: projectionContext.projectionId,
          error: 'projection_source_file_missing',
        })
        return backendConfig
      }

      debugWorld('[World Debug] Decoded buffer length:', buffer.byteLength)
      const preview = getProjectionPreviewMetadata(projectionContext.item)
      const placementOffset = this._getProjectionPlacementOffset(projectionContext)
      const runtimeSource = attachRuntimePreviewStats(
        createRuntimeRenderSource(buffer, {
          id: projectionContext.projectionId,
          name: sourcePayload?.fileName || projectionContext.item?.fileName || 'projection.schematic',
          offset: placementOffset,
          blockCount: preview?.blockCount,
        }),
        preview,
      )
      this._minecraftSchematicRuntimeSource = runtimeSource
      debugWorld('[World Debug] Projection runtime source prepared, bounds:', preview?.bounds)
      let nextConfig = backendConfig

      const derivedSpawnPoint = buildProjectionSpawnPointFromPreview(preview, placementOffset)
      const shouldReplaceSpawnPoint = !!derivedSpawnPoint && (
        !this.backendConfigRecord?.exists
        || !hasSpawnPoint(nextConfig)
        || !isSpawnPointNearProjectionBounds(nextConfig?.player?.spawnPoint, preview, placementOffset)
      )
      if (shouldReplaceSpawnPoint) {
        const spawnPoint = derivedSpawnPoint
        if (spawnPoint) {
          nextConfig = normalizeBackendWorldConfig({
            ...nextConfig,
            player: {
              ...nextConfig?.player,
              spawnPoint,
            },
          })
          try {
            await saveBackendWorldConfigRemote(nextConfig, '', {
              spaceName: projectionContext.spaceName,
              projectionId: projectionContext.projectionId,
            })
            this._assertActive()
          }
          catch (error) {
            this._assertActive()
            console.warn('[World] Failed to save derived spawn point remotely, falling back to local admin cache:', error)
            saveAdminWorldConfig(nextConfig, '', {
              spaceName: projectionContext.spaceName,
              projectionId: projectionContext.projectionId,
            })
          }
        }
      }

      await this._applySchematicPayload({
        offset: placementOffset,
        spawnPoint: nextConfig?.player?.spawnPoint || null,
        movePlayerToSpawn: false,
        awaitRenderOverlay: false,
        runtimeSource: this._minecraftSchematicRuntimeSource,
        runtimeOnly: true,
        options: {
          replaceWorld: true,
          persistModifications: true,
        },
      })
      this._assertActive()
      this._projectionBootstrapApplied = true

      return nextConfig
    }
    catch (error) {
      this._assertActive()
      debugWorld('[World] Failed to initialize projection world:', error)
      emitter.emit('projection:bootstrap-error', {
        spaceName: projectionContext.spaceName,
        projectionId: projectionContext.projectionId,
        error: error?.message || 'projection_bootstrap_failed',
      })
      return backendConfig
    }
  }

  async _applySchematicPayload(payload = {}) {
    this._assertActive()
    const offset = payload.offset || { x: 0, y: 0, z: 0 }
    const spawnPoint = payload.spawnPoint
      && Number.isFinite(Number(payload.spawnPoint.x))
      && Number.isFinite(Number(payload.spawnPoint.y))
      && Number.isFinite(Number(payload.spawnPoint.z))
      ? {
          x: Number(payload.spawnPoint.x),
          y: Number(payload.spawnPoint.y),
          z: Number(payload.spawnPoint.z),
        }
      : null

    const options = {
      ...(payload.options || {}),
      onProgress: (progress) => {
        emitter.emit('schematic:apply-progress', progress)
      },
    }
    const runtimeSource = payload.runtimeSource
      || schematicService.getRuntimeRenderSource(offset)
      || this._minecraftSchematicRuntimeSource
    if (runtimeSource?.buffer instanceof ArrayBuffer) {
      this._minecraftSchematicRuntimeSource = {
        ...runtimeSource,
        offset: normalizeRuntimeOffset(runtimeSource.offset || offset),
      }
    }

    const awaitRenderOverlay = payload.awaitRenderOverlay !== false
    const runtimeOnly = payload.runtimeOnly === true
      && this._minecraftSchematicRuntimeSource?.buffer instanceof ArrayBuffer

    let result
    if (runtimeOnly) {
      const replaceWorld = options.replaceWorld !== false

      if (replaceWorld) {
        this.chunkManager?.setMinecraftRenderOverlayActive?.(false)
        this.chunkManager?.minecraftSchematicLayer?.clear?.()
        this.chunkManager?.syncMinecraftSchematicLayerState?.({
          scheduleSave: false,
        })
      }

      const totalBlocks = getRuntimeRenderBlockCount(this._minecraftSchematicRuntimeSource)
      options.onProgress?.({
        phase: 'runtime-projection-ready',
        processedBlocks: totalBlocks,
        totalBlocks,
        progress: 1,
        runtime: true,
      })

      result = {
        status: 'applied',
        runtimeOnly: true,
        totalBlocks,
        offset: normalizeRuntimeOffset(offset),
        placedBounds: null,
        importDiagnostics: {
          renderMode: 'schematic-renderer-wasm',
          importedChunkCount: 0,
        },
        placed: 0,
        replaced: 0,
        persisted: 0,
        skipped: 0,
        touchedChunks: 0,
        worldClearedChunks: 0,
        skippedOutOfHeight: 0,
      }
    }
    else {
      result = await schematicService.applyToWorld(this.chunkManager, offset, options)
      this._assertActive()
    }

    if (awaitRenderOverlay) {
      try {
        const renderOverlay = await this._syncMinecraftSchematicRenderLayer({
          runtimeSource: this._minecraftSchematicRuntimeSource,
          onProgress: (renderProgress) => {
            emitter.emit('schematic:apply-progress', {
              phase: 'building-minecraft-render-layer',
              ...renderProgress,
              processedStates: renderProgress.processedStates,
              totalStates: renderProgress.totalStates,
              builtMeshes: renderProgress.builtMeshes,
              progress: Number.isFinite(Number(renderProgress.progress))
                ? Number(renderProgress.progress)
                : 0,
            })
          },
        })
        this._assertActive()
        result.renderOverlay = renderOverlay
      }
      catch (renderError) {
        this._assertActive()
        console.warn('[World] Failed to rebuild Minecraft schematic render layer:', renderError)
        result.renderOverlayError = renderError?.message || 'minecraft_render_overlay_failed'
      }
    }
    else {
      this._needsMinecraftSchematicRenderLayerRestore = true
      result.renderOverlayPending = true
    }

    if (spawnPoint) {
      this._applyBackendSpawn({ spawnPoint }, { movePlayer: !!payload.movePlayerToSpawn })
      result.spawnPoint = spawnPoint
    }

    const persistenceSaved = await this._saveSharedWorldState()
    this._assertActive()
    result.persistenceSaved = persistenceSaved
    return result
  }

  async _applyBackendRuntimeConfig(runtimeConfig = null, options = {}) {
    this._assertActive()
    const { movePlayer = false } = options
    const config = runtimeConfig || await loadBackendWorldConfig()
    this._assertActive()
    this._applyBackendUi(config.ui)
    await this._applyBackendSettings(config.settings)
    this._assertActive()
    this._applyPortalLinks(config.settings?.portalLinks)
    this._applyBackendSpawn(config.player, { movePlayer })
  }

  _applyBackendUi(uiConfig) {
    const ui = useUiStore()
    ui.applyBackendUiConfig(uiConfig)
  }

  async _applyBackendSettings(settingsConfig = {}) {
    const settings = useSettingsStore()

    if (settingsConfig.cameraPreset) {
      settings.applyCameraPreset(settingsConfig.cameraPreset)
    }
    if (settingsConfig.visualPreset) {
      settings.applyVisualPreset(settingsConfig.visualPreset)
    }

    const chunk = settingsConfig.chunk || {}
    if (chunk.height !== undefined && this.chunkManager && chunk.height !== this.chunkManager.chunkHeight) {
      await this._rebuildTerrainWithChunkHeight(chunk.height)
      this._assertActive()
    }
    if (chunk.viewDistance !== undefined)
      settings.setChunkViewDistance(chunk.viewDistance)
    if (chunk.unloadPadding !== undefined)
      settings.setChunkUnloadPadding(chunk.unloadPadding)

    const environment = settingsConfig.environment || {}
    if (environment.skyMode !== undefined)
      settings.setEnvSkyMode(environment.skyMode)
    if (environment.sunIntensity !== undefined)
      settings.setEnvSunIntensity(environment.sunIntensity)
    if (environment.ambientIntensity !== undefined)
      settings.setEnvAmbientIntensity(environment.ambientIntensity)
    if (environment.fogDensity !== undefined)
      settings.setEnvFogDensity(environment.fogDensity)
    if (environment.timeOfDay !== undefined)
      settings.setEnvTimeOfDay(environment.timeOfDay)
    if (environment.timeAutoPlay !== undefined)
      settings.setEnvTimeAutoPlay(environment.timeAutoPlay)
  }

  async _rebuildTerrainWithChunkHeight(nextChunkHeight) {
    this._assertActive()
    if (!this.chunkManager) {
      return
    }

    const nextHeight = Number(nextChunkHeight)
    if (!Number.isFinite(nextHeight) || nextHeight <= 0) {
      return
    }

    const previousManager = this.chunkManager
    if (previousManager.chunkHeight === nextHeight) {
      return
    }

    const snapshot = previousManager.persistence?.exportSnapshot?.() || null

    const nextManager = new ChunkManager({
      chunkWidth: previousManager.chunkWidth,
      chunkHeight: nextHeight,
      viewDistance: previousManager.viewDistance,
      unloadPadding: previousManager.unloadPadding,
      worldName: previousManager.persistence?.worldName,
      useIndexedDB: previousManager.persistence?.useIndexedDB,
    })
    await nextManager.waitForPersistenceReady?.()
    if (this._lifecycle.signal.aborted)
      nextManager.destroy()
    this._assertActive()

    if (snapshot && nextManager.persistence?.applySnapshot) {
      await nextManager.persistence.applySnapshot(snapshot, { persist: true })
      if (this._lifecycle.signal.aborted)
        nextManager.destroy()
      this._assertActive()
      nextManager.restoreRuntimeStateFromPersistence?.()
    }

    previousManager.destroy()

    this.chunkManager = nextManager
    this.experience.terrainDataManager = nextManager
    if (this.minecraftSchematicRenderLayer) {
      this.minecraftSchematicRenderLayer.chunkManager = nextManager
      void this._restoreMinecraftSchematicRenderLayer()
    }

    if (this.blockRaycaster) {
      this.blockRaycaster.chunkManager = nextManager
    }
    if (this.blockInteractionManager) {
      this.blockInteractionManager.chunkManager = nextManager
    }

    debugWorld(`[World] Chunk height updated: ${previousManager.chunkHeight} -> ${nextHeight}`)
  }

  _applyBackendSpawn(playerConfig = {}, options = {}) {
    const { movePlayer = false } = options

    if (!this.player)
      return

    const spawnPoint = playerConfig.spawnPoint
    if (!spawnPoint)
      return

    this.player.setRespawnPoint(spawnPoint.x, spawnPoint.y, spawnPoint.z, movePlayer)

    if (movePlayer && playerConfig.view) {
      const yaw = Number(playerConfig.view.yaw)
      const pitch = Number(playerConfig.view.pitch)

      if (Number.isFinite(yaw)) {
        this.player.setFacing((yaw * Math.PI) / 180)
      }

      if (Number.isFinite(pitch) && this.experience.camera) {
        const pitchRadians = (pitch * Math.PI) / 180
        this.experience.camera.gameplayPitch = pitchRadians
        this.experience.camera.gameplayPitchTarget = pitchRadians
      }
    }

    if (playerConfig.flight) {
      this.player.setFlightOptions(playerConfig.flight)
    }
  }

  /**
   * A shared link carries ?at=x,y,z: drop the player there instead of the spawn.
   * Runs after the backend spawn so it wins, and only once per page load.
   */
  _applySharedPosition() {
    if (this._sharedPositionApplied) {
      return
    }
    this._sharedPositionApplied = true

    const shared = readSharedPosition()
    if (!shared || !this.player) {
      return
    }

    this.player.setRespawnPoint(shared.x, shared.y, shared.z, true)
    emitter.emit('hud:toast', { text: '已传送到分享的位置' })
  }

  _applyPortalLinks(portalLinkConfig = {}) {
    this.portalLinkController?.setConfig(portalLinkConfig)
  }

  async _ensureMinecraftSchematicRenderLayer() {
    this._assertActive()
    if (!this.minecraftSchematicRenderLayer) {
      this.minecraftSchematicRenderLayer = new MinecraftSchematicRenderLayer({
        chunkManager: this.chunkManager,
      })
    }

    this.minecraftSchematicRenderLayer.chunkManager = this.chunkManager
    return this.minecraftSchematicRenderLayer
  }

  async _syncMinecraftSchematicRenderLayer(options = {}) {
    this._assertActive()
    const schematicLayer = this.chunkManager?.getImportedMinecraftBlockLayer?.()
    const stats = schematicLayer?.getStats?.() || { blockCount: 0 }
    const runtimeSource = options.runtimeSource || this._minecraftSchematicRuntimeSource || null
    const runtimeBlockCount = getRuntimeRenderBlockCount(runtimeSource)
    debugWorld('[World Debug] _syncMinecraftSchematicRenderLayer:', { blockCount: stats.blockCount, hasSchematicLayer: !!schematicLayer })

    if (!stats.blockCount && !runtimeBlockCount && !(runtimeSource?.buffer instanceof ArrayBuffer)) {
      this.chunkManager?.setMinecraftRenderOverlayActive?.(false)
      this.minecraftSchematicRenderLayer?.clear?.()
      this._needsMinecraftSchematicRenderLayerRestore = false
      return {
        uniqueBlockStates: 0,
        builtMeshes: 0,
        resourcePackStatus: {
          attempted: false,
          loaded: false,
          source: 'none',
        },
      }
    }

    const renderLayer = await this._ensureMinecraftSchematicRenderLayer()
    this._assertActive()
    if (runtimeSource?.buffer instanceof ArrayBuffer) {
      renderLayer.setRuntimeSource(runtimeSource)
    }
    else if ('runtimeSource' in options) {
      renderLayer.setRuntimeSource(null)
    }

    const layerForRender = stats.blockCount
      ? schematicLayer
      : {
          getStats: () => ({
            blockCount: runtimeBlockCount,
          }),
        }

    const result = await renderLayer.rebuildFromLayer(layerForRender, {
      ...options,
      runtimeSource,
    })
    this._assertActive()
    this.chunkManager?.setMinecraftRenderOverlayActive?.(true)
    this._needsMinecraftSchematicRenderLayerRestore = false

    if (runtimeSource?.buffer instanceof ArrayBuffer) {
      const importedBlockUpdates = this.chunkManager?.getImportedMinecraftBlockRefreshUpdates?.({
        includeLayerBlocks: true,
        includeTransientRemoved: true,
      }) || []
      if (importedBlockUpdates.length) {
        this.chunkManager?.refreshImportedMinecraftBlocks?.(importedBlockUpdates)
      }
    }

    return result
  }

  async _restoreMinecraftSchematicRenderLayer(options = {}) {
    const startedAt = performance.now()
    try {
      const result = await this._syncMinecraftSchematicRenderLayer(options)
      this._assertActive()
      debugWorld('[World] Restored Minecraft schematic render layer', {
        progressive: options.progressive !== false,
        builtMeshes: result?.builtMeshes ?? 0,
        uniqueBlockStates: result?.uniqueBlockStates ?? 0,
        elapsedMs: Number((performance.now() - startedAt).toFixed(2)),
      })
    }
    catch (error) {
      if (!this._lifecycle.signal.aborted)
        console.warn('[World] Failed to restore Minecraft schematic render layer:', error)
    }
  }

  _cancelMinecraftSchematicRenderLayerSync() {
    if (this._minecraftRenderLayerSyncTimer) {
      clearTimeout(this._minecraftRenderLayerSyncTimer)
      this._minecraftRenderLayerSyncTimer = null
    }
  }

  _cancelInitialMinecraftSchematicRenderLayerRestore() {
    if (this._minecraftRenderLayerRestoreTimer) {
      clearTimeout(this._minecraftRenderLayerRestoreTimer)
      this._minecraftRenderLayerRestoreTimer = null
    }
  }

  _scheduleInitialMinecraftSchematicRenderLayerRestore(delayMs = 48) {
    this._cancelInitialMinecraftSchematicRenderLayerRestore()
    debugWorld('[World] Scheduling initial Minecraft schematic render layer restore', {
      delayMs,
      projectionId: this.activeProjectionContext?.projectionId || '',
    })
    this._minecraftRenderLayerRestoreTimer = setTimeout(() => {
      this._minecraftRenderLayerRestoreTimer = null
      void this._restoreMinecraftSchematicRenderLayer({
        progressive: true,
      })
    }, delayMs)
  }

  _scheduleMinecraftSchematicRenderLayerSync(delayMs = 60) {
    this._cancelMinecraftSchematicRenderLayerSync()

    this._minecraftRenderLayerSyncTimer = setTimeout(() => {
      this._minecraftRenderLayerSyncTimer = null
      void this._syncMinecraftSchematicRenderLayer()
    }, delayMs)
  }

  async _syncMinecraftSchematicRenderLayerBlockStates(blockStates = [], options = {}) {
    this._assertActive()
    const normalizedBlockStates = [...new Set(
      (Array.isArray(blockStates) ? blockStates : [])
        .map(blockState => String(blockState || '').trim())
        .filter(Boolean),
    )]
    if (!normalizedBlockStates.length) {
      return null
    }

    const schematicLayer = this.chunkManager?.getImportedMinecraftBlockLayer?.()
    const stats = schematicLayer?.getStats?.() || { blockCount: 0 }
    if (!stats.blockCount) {
      this.chunkManager?.setMinecraftRenderOverlayActive?.(false)
      this.minecraftSchematicRenderLayer?.clear?.()
      return null
    }

    const renderLayer = await this._ensureMinecraftSchematicRenderLayer()
    this._assertActive()
    const runtimeActive = renderLayer?.isRuntimeRendererActive?.()

    if (
      this._needsMinecraftSchematicRenderLayerRestore
      || !this.minecraftSchematicRenderLayer?.getStats?.()?.meshCount
      || (!runtimeActive && !this.chunkManager?.minecraftRenderOverlayActive)
    ) {
      return this._syncMinecraftSchematicRenderLayer({
        progressive: true,
        ...options,
      })
    }

    const result = await renderLayer.syncBlockStatesFromLayer(schematicLayer, normalizedBlockStates, options)
    this._assertActive()
    if (!runtimeActive) {
      this.chunkManager?.setMinecraftRenderOverlayActive?.(true)
    }
    return result
  }

  _onMinecraftBlockBreakComplete(payload = {}) {
    const affectedBlockStates = Array.isArray(payload?.affectedBlockStates) ? payload.affectedBlockStates : []
    const runtimeActive = this.minecraftSchematicRenderLayer?.isRuntimeRendererActive?.()

    if (payload?.source === 'minecraft-schematic' && runtimeActive) {
      return
    }

    if (payload?.source === 'minecraft-schematic' && affectedBlockStates.length) {
      this._cancelMinecraftSchematicRenderLayerSync()
      void this._syncMinecraftSchematicRenderLayerBlockStates(affectedBlockStates).catch((error) => {
        if (!this._lifecycle.signal.aborted)
          console.error('[World] Failed to sync changed block states:', error)
      })
      return
    }

    if (this.chunkManager?.minecraftRenderOverlayActive) {
      this._scheduleMinecraftSchematicRenderLayerSync()
    }
  }

  _onMinecraftBlockPlace(payload = {}) {
    // 放置与开关交互走同一条会话层补丁路径，渲染层同步规则一致
    this._onMinecraftBlockUse(payload)
  }

  _onMinecraftBlockUse(payload = {}) {
    const affectedBlockStates = Array.isArray(payload?.affectedBlockStates) ? payload.affectedBlockStates : []
    const runtimeActive = this.minecraftSchematicRenderLayer?.isRuntimeRendererActive?.()

    if (payload?.source === 'minecraft-schematic' && runtimeActive) {
      return
    }

    if (payload?.source === 'minecraft-schematic' && affectedBlockStates.length) {
      this._cancelMinecraftSchematicRenderLayerSync()
      void this._syncMinecraftSchematicRenderLayerBlockStates(affectedBlockStates).catch((error) => {
        if (!this._lifecycle.signal.aborted)
          console.error('[World] Failed to sync changed block states:', error)
      })
      return
    }

    if (payload?.source === 'minecraft-schematic' || this.chunkManager?.minecraftRenderOverlayActive) {
      this._scheduleMinecraftSchematicRenderLayerSync()
    }
  }

  async _loadSharedWorldState() {
    return this._worldStatePersistence.loadSharedWorldState()
  }

  async _saveSharedWorldState() {
    const persistence = this.chunkManager?.persistence
    if (!persistence?.exportSnapshot) {
      return false
    }

    return this._worldStatePersistence.saveSharedWorldState({
      exportSnapshot: () => persistence.exportSnapshot(),
      chunkWidth: this.chunkManager.chunkWidth,
    })
  }

  /** 地形：ChunkManager（Minecraft 方块数据层）+ 暴露 terrainDataManager */
  async _initTerrain(config = null, sharedWorldState = null) {
    this._assertActive()
    const { spaceName: activeSpace, projectionId: activeProjectionId } = this._worldStatePersistence.scope
    const scopedWorldName = buildSpaceScopedKey('terrain-persistence', activeSpace, activeProjectionId)
    const backendChunk = config?.settings?.chunk || {}
    const chunkHeight = backendChunk.height ?? CHUNK_BASIC_CONFIG.chunkHeight
    const viewDistance = backendChunk.viewDistance ?? CHUNK_BASIC_CONFIG.viewDistance
    const unloadPadding = useSettingsStore().chunkUnloadPadding ?? CHUNK_BASIC_CONFIG.unloadPadding

    this.chunkManager = new ChunkManager({
      chunkWidth: CHUNK_BASIC_CONFIG.chunkWidth,
      chunkHeight,
      viewDistance,
      unloadPadding,
      worldName: scopedWorldName || 'default',
    })
    await this.chunkManager.waitForPersistenceReady?.()
    this._assertActive()

    if (sharedWorldState && this.chunkManager?.persistence?.applySnapshot) {
      await this.chunkManager.persistence.applySnapshot(sharedWorldState, { persist: true })
      this._assertActive()
      this.chunkManager.restoreRuntimeStateFromPersistence?.()
    }

    this.experience.terrainDataManager = this.chunkManager

    const runtimeSnapshot = this.chunkManager.persistence?.exportSnapshot?.() || null
    if (!hasSnapshotContent(sharedWorldState) && hasSnapshotContent(runtimeSnapshot)) {
      void this._saveSharedWorldState()
    }
  }

  /** 玩家 + 相机 Rig，依赖地形（贴地/碰撞用 terrainDataManager） */
  _initPlayerAndCamera() {
    this.player = new Player(this.experience)
    this.portalLinkController = new PortalLinkController({
      player: this.player,
      getTerrainProvider: () => this.experience.terrainDataManager,
      onPortalTrigger: ({ type, url }) => {
        const navigated = navigateToUrl(url)
        if (!navigated) {
          debugWorld('[World] Ignored invalid portal link target', {
            type,
            url,
          })
        }
      },
    })
    this.cameraRig = new CameraRig()
    this.cameraRig.attachPlayer(this.player)
    this.experience.camera.attachRig(this.cameraRig)

    const camera = this.experience.camera
    const isFirstPerson = camera?.currentMode === camera?.cameraModes?.FIRST_PERSON
    this.player.setFirstPersonHidden(!!isFirstPerson)
  }

  /** 环境（天空、光照等） */
  _initEnvironment() {
    this.environment = new Environment()
  }

  /** 方块交互链：射线、选中框、挖矿控制器/覆盖层、交互管理器 */
  _initBlockInteraction() {
    this.blockRaycaster = new BlockRaycaster({
      chunkManager: this.chunkManager,
      maxDistance: INTERACTION_CONFIG.raycast.maxDistance,
      useMouse: false,
    })
    this.blockSelectionHelper = new BlockSelectionHelper({ enabled: true })
    this.blockMiningController = new BlockMiningController({
      enabled: true,
      miningDuration: INTERACTION_CONFIG.mining.duration,
    })
    this.blockMiningOverlay = new BlockMiningOverlay()
    this.blockInteractionManager = new BlockInteractionManager({
      chunkManager: this.chunkManager,
      blockRaycaster: this.blockRaycaster,
      blockMiningController: this.blockMiningController,
    })
  }

  /** 视觉效果：破碎粒子、拾取动画 */
  _initEffects() {
    this.blockBreakParticles = new BlockBreakParticles()
    this.itemPickupAnimator = new ItemPickupAnimator()
  }

  /** 设置变更监听（视距等） */
  _setupSettingsListeners() {
    emitter.on('settings:chunks-changed', (data) => {
      if (!this.chunkManager)
        return
      if (data.viewDistance !== undefined)
        this.chunkManager.viewDistance = data.viewDistance
      if (data.unloadPadding !== undefined) {
        this.chunkManager.unloadPadding = data.unloadPadding
        this.minecraftSchematicRenderLayer?.setUnloadPadding?.(data.unloadPadding)
      }
    })
  }

  /**
   * 每帧更新，顺序与依赖一致：原理图渲染层 → 挖矿 → 玩家/环境 → 射线/选中框 → 粒子
   */
  update() {
    if (this.minecraftSchematicRenderLayer)
      this.minecraftSchematicRenderLayer.update()
    if (this.redstoneReplayController)
      this.redstoneReplayController.update()
    if (this.blockMiningController)
      this.blockMiningController.update()
    if (this.player)
      this.player.update()
    if (this.portalLinkController)
      this.portalLinkController.update()
    if (this.environment)
      this.environment.update()
    if (this.blockRaycaster)
      this.blockRaycaster.update()
    if (this.blockSelectionHelper)
      this.blockSelectionHelper.update()
    if (this.blockBreakParticles)
      this.blockBreakParticles.update()
  }

  destroy() {
    if (this._lifecycle.signal.aborted)
      return
    this._lifecycle.abort()
    emitter.off('core:ready', this._onResourcesReady)
    this._cancelMinecraftSchematicRenderLayerSync()
    this._cancelInitialMinecraftSchematicRenderLayerRestore()
    this.isSceneReady = false
    emitter.off('game:block-break-complete', this._onMinecraftBlockBreakComplete)
    emitter.off('game:block-place', this._onMinecraftBlockPlace)
    emitter.off('game:block-use', this._onMinecraftBlockUse)

    // Destroy child components
    this.blockMiningOverlay?.dispose()
    this.blockInteractionManager?.destroy()
    this.blockMiningController?.destroy()
    this.blockBreakParticles?.destroy()
    this.itemPickupAnimator?.destroy()
    this.blockSelectionHelper?.dispose()
    this.blockRaycaster?.destroy()
    this.environment?.destroy()
    this.cameraRig?.destroy()
    this.player?.destroy()
    this.portalLinkController = null
    this.redstoneReplayController?.destroy()
    this.redstoneReplayController = null
    this.minecraftSchematicRenderLayer?.dispose()
    this.chunkManager?.destroy()

    // Clear terrainDataManager reference
    if (this.experience.terrainDataManager === this.chunkManager) {
      this.experience.terrainDataManager = null
    }
  }
}
