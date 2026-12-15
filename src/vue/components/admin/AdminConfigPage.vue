<script setup>
import { loadAdminAuthSession } from '@three/auth/admin-auth.js'
import { PRESET_NAMES } from '@three/config/settings-presets.js'
import {
  buildSpaceProjectionUrl,
  buildSpaceWorldsUrl,
  getActiveProjectionId,
  getActiveSpaceName,
  isSpaceProjectionRoute,
} from '@three/utils/space-context.js'
import { navigateToUrl } from '@three/utils/navigation.js'
import {
  checkProjectionNameAvailability,
  createGalleryItem,
} from '@three/gallery/gallery-api.js'
import emitter from '@three/utils/event/event-bus.js'
import {
  ensureProjectionDisplayName,
  isValidProjectionName,
  sanitizeProjectionNameInput,
} from '@three/utils/projection-name.js'
import {
  buildProjectionBlockSpawnPoint,
  buildProjectionTopCenterSpawnPoint,
} from '@three/utils/projection-spawn.js'

import {
  DEFAULT_BACKEND_WORLD_CONFIG,
  loadBackendWorldConfig,
  normalizeBackendWorldConfig,
  saveBackendWorldConfigRemote,
  saveAdminWorldConfig,
} from '@three/world/backend-world-config.js'
import { normalizeRedstoneSwitch } from '@three/world/redstone-sim/switch-recorder.js'
import { resolveSwitchType, SWITCH_INPUTS } from '@three/world/redstone-sim/switch-types.js'
import { simulateSwitchReplay } from '@three/world/redstone-sim/switch-sim-loader.js'
import {
  clearAdminSchematicFile,
  loadAdminSchematicFile,
  saveAdminSchematicFile,
} from '@three/world/terrain/admin-schematic-storage.js'
import {
  clearMinecraftResourcePack,
  loadMinecraftResourcePack,
  saveMinecraftResourcePackFile,
} from '@three/world/terrain/minecraft-resource-pack-storage.js'
import schematicService from '@three/world/terrain/schematic-service.js'
import SchematicRendererCanvas from '@ui-components/admin/SchematicRendererCanvas.vue'
import ThumbnailSkyPicker from '@ui-components/admin/ThumbnailSkyPicker.vue'
import ProviderIcon from '@ui-components/auth/ProviderIcon.vue'
import RedstoneCredits from '@ui-components/redstone/RedstoneCredits.vue'
import { useGalleryAuth } from '@ui/composables/useGalleryAuth.js'

import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'

const ReplayModImport = defineAsyncComponent(() => import('@ui-components/replaymod/ReplayModImport.vue'))
const replayFile = shallowRef(null)

const {
  authProviders,
  isAuthenticating,
  authError,
  currentAccount,
  currentAccountId,
  handleProviderAuth,
} = useGalleryAuth({
  mode: 'admin',
  onAuthenticated: async (session) => {
    setStatus(`已使用 ${session.account.provider} 登录: ${session.account.name || session.account.email || session.account.id}`, 'success')
    await hydrateCurrentAccountData()
  },
})
const configDraft = ref(structuredClone(DEFAULT_BACKEND_WORLD_CONFIG))
const statusText = ref('')
const statusType = ref('neutral')
const isApplying = ref(false)

const currentAccountDisplay = computed(() => {
  const account = currentAccount.value
  if (!account) {
    return ''
  }
  return account.name || account.email || account.id
})
const isAuthenticated = computed(() => !!currentAccount.value)

// 原理图导入状态
const schematicFile = ref(null)
const schematicSourceFile = ref(null)
const schematicObject = ref(null)
const schematicPreview = ref(null)
const schematicProjectionName = ref('')
const schematicVisibility = ref('public')
const thumbnailSky = ref('noon')
const isParsingSchematic = ref(false)
const schematicOffsetY = ref(0)
const schematicApplyProgress = ref(null)
const resourcePackInfo = ref(null)
const isSavingResourcePack = ref(false)
const schematicRendererCanvasRef = ref(null)
const projectionSpawnSelection = ref(null)

const redstoneRecording = ref('door')
const machineSeconds = ref(10)
const redstoneSwitch = ref(null)
const isPickingRedstoneSwitch = ref(false)
const isCheckingRedstoneSwitch = ref(false)
const redstoneSwitchStatus = ref({ text: '', warning: false })
const redstoneDoorStateOptions = [
  { value: 'closed', label: '关着' },
  { value: 'open', label: '开着' },
]

const cameraPresetOptions = PRESET_NAMES
const visualPresetOptions = PRESET_NAMES
const projectionVisibilityOptions = [
  { value: 'public', label: '公开' },
  { value: 'private', label: '私有' },
]

const normalizedDraft = computed(() => {
  return normalizeBackendWorldConfig(configDraft.value)
})

const normalizedSnapshot = computed(() => {
  return JSON.stringify(normalizedDraft.value)
})

const lastSavedSnapshot = ref('')

const isDirty = computed(() => {
  return normalizedSnapshot.value !== lastSavedSnapshot.value
})

const schematicPlacedBounds = computed(() => {
  const bounds = schematicPreview.value?.bounds
  if (!bounds || bounds.minX === null || bounds.maxX === null) {
    return null
  }

  const yOffset = normalizeSchematicOffsetY(schematicOffsetY.value)
  return {
    ...bounds,
    minY: bounds.minY + yOffset,
    maxY: bounds.maxY + yOffset,
  }
})

const formattedProjectionSpawnPoint = computed(() => {
  const spawnPoint = resolveProjectionSpawnPointFromSelection()
    || configDraft.value?.player?.spawnPoint
    || {}
  const parts = ['x', 'y', 'z'].map((axis) => {
    const value = Number(spawnPoint[axis])
    if (!Number.isFinite(value)) {
      return '0'
    }
    return Number(value.toFixed(2)).toString()
  })
  return `(${parts.join(', ')})`
})

const sanitizedProjectionName = computed(() => sanitizeProjectionNameInput(schematicProjectionName.value))
const previewProjectionDisplayName = computed(() => {
  return ensureProjectionDisplayName(
    schematicProjectionName.value,
    schematicPreview.value?.name || schematicFile.value || 'World',
  )
})
const projectionVisibilityHelpText = computed(() => {
  return schematicVisibility.value === 'private'
    ? '私有投影在退出登录后不会公开展示，只有已登录并具备管理权限时可见。'
    : '公开投影在退出登录后仍然可见。'
})
const resourcePackSignature = computed(() => {
  const info = resourcePackInfo.value
  if (!info) {
    return 'built-in'
  }

  return [
    info.key || 'custom',
    info.fileName || 'resource-pack.zip',
    info.updatedAt || 0,
    info.size || 0,
  ].join(':')
})

const schematicProgressPercent = computed(() => {
  if (!schematicApplyProgress.value) {
    return 0
  }
  return Math.round((schematicApplyProgress.value.progress || 0) * 100)
})

const schematicProgressLabel = computed(() => {
  const phase = schematicApplyProgress.value?.phase
  if (!phase) {
    return ''
  }

  const labelMap = {
    'prepare': '准备中',
    'clearing-world': '清空世界',
    'placing-blocks': '写入方块',
    'building-minecraft-render-layer': '构建真实方块渲染',
    'rebuilding-chunks': '重建区块网格',
    'done': '完成',
  }

  return labelMap[phase] || phase
})

function normalizeSchematicOffsetY(value) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) {
    return 0
  }
  return Math.min(100, Math.max(0, Math.round(numeric)))
}

function onSchematicApplyProgress(payload) {
  schematicApplyProgress.value = payload
}

function setStatus(message, type = 'neutral') {
  statusText.value = message
  statusType.value = type
}

function getCurrentRouteScope() {
  return {
    spaceName: getActiveSpaceName(),
    projectionId: getActiveProjectionId(),
  }
}

function getPreviewPlacementOffset() {
  return {
    x: 0,
    y: normalizeSchematicOffsetY(schematicOffsetY.value),
    z: 0,
  }
}

function resolveProjectionSpawnPointFromSelection(selection = projectionSpawnSelection.value) {
  if (!selection || typeof selection !== 'object') {
    return null
  }

  if (selection.type === 'block') {
    return buildProjectionBlockSpawnPoint(selection, getPreviewPlacementOffset())
  }

  if (selection.type === 'bounds-center-top') {
    return buildProjectionTopCenterSpawnPoint(
      schematicPreview.value?.bounds || null,
      getPreviewPlacementOffset(),
    )
  }

  return null
}

function syncDraftSpawnPointFromSelection() {
  const spawnPoint = resolveProjectionSpawnPointFromSelection()
  if (!spawnPoint) {
    return null
  }

  configDraft.value = normalizeBackendWorldConfig({
    ...configDraft.value,
    player: {
      ...configDraft.value?.player,
      spawnPoint,
    },
  })
  return spawnPoint
}

function primeProjectionSpawnSelectionForCreate() {
  if (getActiveProjectionId() || !schematicPreview.value) {
    projectionSpawnSelection.value = null
    return null
  }

  projectionSpawnSelection.value = {
    type: 'bounds-center-top',
  }
  return resolveProjectionSpawnPointFromSelection()
}

function markSaved(config) {
  configDraft.value = config
  lastSavedSnapshot.value = JSON.stringify(config)
}

function backToGame() {
  const spaceName = getActiveSpaceName()
  if (spaceName && !isSpaceProjectionRoute()) {
    navigateToUrl(buildSpaceWorldsUrl(spaceName), { replace: true })
    return
  }

  window.location.hash = ''
}

async function restorePersistedSchematic() {
  const scopeId = currentAccountId.value || ''
  let persisted = await loadAdminSchematicFile(scopeId)
  let restoredFromScope = scopeId

  if (!persisted?.file && scopeId) {
    persisted = await loadAdminSchematicFile('')
    restoredFromScope = ''
  }

  if (!persisted?.file) {
    clearSchematicFile({ withStatus: false })
    return
  }

  isParsingSchematic.value = true
  try {
    const schematic = await schematicService.parseFile(persisted.file)
    schematicObject.value = schematic
    schematicFile.value = persisted.fileName || persisted.file.name || null
    schematicSourceFile.value = persisted.file
    schematicPreview.value = schematicService.getPreview()
    schematicOffsetY.value = normalizeSchematicOffsetY(schematicOffsetY.value)
    resetRedstoneSwitch()
    primeProjectionSpawnSelectionForCreate()
    if (!sanitizedProjectionName.value) {
      schematicProjectionName.value = ensureProjectionDisplayName(
        schematic.name || persisted.fileName || persisted.file.name || '',
      )
    }
    if (scopeId && restoredFromScope !== scopeId) {
      await saveAdminSchematicFile({
        accountId: scopeId,
        file: persisted.file,
      })
    }
    setStatus(`已恢复投影文件: ${schematic.name} (${schematicPreview.value.blockCount} 方块)`, 'success')
  }
  catch (error) {
    clearSchematicFile({ withStatus: false })
    setStatus(`恢复投影文件失败: ${error.message}`, 'warning')
  }
  finally {
    isParsingSchematic.value = false
  }
}

async function hydrateCurrentAccountData() {
  if (!isAuthenticated.value) {
    return
  }

  await loadCurrentConfig()
  await restorePersistedSchematic()
  await loadCurrentResourcePackInfo()
}

async function loadCurrentConfig() {
  const loaded = await loadBackendWorldConfig(currentAccountId.value, getCurrentRouteScope())
  markSaved(loaded)
  setStatus('已读取当前生效配置', 'success')
}

function formatTimeOfDayLabel(value) {
  const normalized = Math.min(1, Math.max(0, Number(value) || 0))
  const totalMinutes = Math.round(normalized * 24 * 60) % (24 * 60)
  const hours = String(Math.floor(totalMinutes / 60)).padStart(2, '0')
  const minutes = String(totalMinutes % 60).padStart(2, '0')
  return `${hours}:${minutes}`
}

async function loadCurrentResourcePackInfo() {
  resourcePackInfo.value = await loadMinecraftResourcePack(getCurrentRouteScope())
}

async function handleResourcePackFileSelect(event) {
  const file = event.target?.files?.[0]
  if (!file) {
    return
  }

  isSavingResourcePack.value = true
  try {
    resourcePackInfo.value = await saveMinecraftResourcePackFile(file, getCurrentRouteScope())
    emitter.emit('minecraft:resource-pack-changed', {
      ...getCurrentRouteScope(),
      fileName: resourcePackInfo.value?.fileName || file.name,
    })
    setStatus(`已激活资源包: ${resourcePackInfo.value?.fileName || file.name}`, 'success')
  }
  catch (error) {
    setStatus(`资源包导入失败: ${error?.message || 'unknown_error'}`, 'warning')
  }
  finally {
    isSavingResourcePack.value = false
    event.target.value = ''
  }
}

async function clearCurrentResourcePack() {
  await clearMinecraftResourcePack(getCurrentRouteScope())
  await loadCurrentResourcePackInfo()
  emitter.emit('minecraft:resource-pack-changed', getCurrentRouteScope())
  setStatus('已恢复内置 Minecraft 资源包', 'neutral')
}

function resetToDefaultTemplate() {
  configDraft.value = structuredClone(DEFAULT_BACKEND_WORLD_CONFIG)
  setStatus('已重置为默认模板（未保存）', 'warning')
}

async function applyConfig() {
  isApplying.value = true
  let saved = null

  try {
    saved = await saveBackendWorldConfigRemote(configDraft.value, currentAccountId.value, getCurrentRouteScope())
    setStatus('已保存并应用（服务端已持久化）', 'success')
  }
  catch {
    saved = saveAdminWorldConfig(configDraft.value, currentAccountId.value, getCurrentRouteScope())
    setStatus('服务端保存失败，已回退到本地保存并应用', 'warning')
  }

  markSaved(saved)
  emitter.emit('backend:config-updated', saved)
  isApplying.value = false
}

function formatSliderValue(value, digits = 0) {
  const num = Number(value)
  if (!Number.isFinite(num)) {
    return '-'
  }
  return digits > 0 ? num.toFixed(digits) : String(Math.round(num))
}

function formatSliderDisplay(value, max, digits = 0) {
  return `${formatSliderValue(value, digits)} / ${formatSliderValue(max, digits)}`
}

async function handleSchematicFileSelect(event) {
  const file = event.target.files?.[0]
  if (!file) {
    return
  }

  if (/\.mcpr$/iu.test(file.name)) {
    replayFile.value = file
    event.target.value = ''
    setStatus('已选择 ReplayMod 录像，正在准备预览。', 'neutral')
    return
  }
  if (!/\.(litematic|schem|schematic|bp)$/iu.test(file.name)) {
    setStatus('请选择 .litematic、.schem、.schematic、Axiom .bp 或 ReplayMod .mcpr 文件', 'warning')
    event.target.value = ''
    return
  }
  replayFile.value = null

  isParsingSchematic.value = true
  try {
    const schematic = await schematicService.parseFile(file)
    schematicObject.value = schematic
    schematicFile.value = file.name
    schematicSourceFile.value = file
    thumbnailSky.value = 'noon'
    schematicPreview.value = schematicService.getPreview()
    schematicProjectionName.value = ensureProjectionDisplayName(
      schematic.name || file.name.replace(/\.(litematic|schem|schematic|bp)$/iu, ''),
    )
    schematicOffsetY.value = normalizeSchematicOffsetY(schematicOffsetY.value)
    resetRedstoneSwitch()
    primeProjectionSpawnSelectionForCreate()
    await saveAdminSchematicFile({
      accountId: currentAccountId.value,
      file,
    })
    const yInfo = schematicPreview.value?.yStats
    if (yInfo?.hasBlocksBelowZero) {
      setStatus(
        `已加载原理图: ${schematic.name} (${schematicPreview.value.blockCount} 方块)，检测到 Y<0 方块 ${yInfo.blocksBelowZero}`,
        'warning',
      )
    }
    else {
      setStatus(`已加载原理图: ${schematic.name} (${schematicPreview.value.blockCount} 方块，${schematic.format || 'litematic'})`, 'success')
    }
  }
  catch (error) {
    schematicObject.value = null
    schematicPreview.value = null
    setStatus(`解析失败: ${error.message}`, 'warning')
  }
  finally {
    isParsingSchematic.value = false
  }
}

function clearSchematicFile({ withStatus = true } = {}) {
  schematicFile.value = null
  schematicSourceFile.value = null
  schematicObject.value = null
  schematicPreview.value = null
  projectionSpawnSelection.value = null
  resetRedstoneSwitch()
  schematicProjectionName.value = ''
  schematicVisibility.value = 'public'
  schematicOffsetY.value = 0
  clearAdminSchematicFile(currentAccountId.value || '')
  if (withStatus) {
    setStatus('已清除原理图', 'neutral')
  }
}

async function applySchematic() {
  if (!schematicPreview.value) {
    setStatus('未装载原理图', 'warning')
    return
  }

  // 检查是否在投影视图中
  const spaceName = getActiveSpaceName()
  const projectionId = getActiveProjectionId()
  const isInProjection = isSpaceProjectionRoute()

  if (!isInProjection && spaceName && projectionId) {
    setStatus('当前在投影设置页，正在进入该投影以应用原理图...', 'neutral')
    navigateToUrl(buildSpaceProjectionUrl(spaceName, projectionId))
    return
  }

  // 如果不在投影视图，先创建 Gallery Item 然后跳转
  if (!isInProjection) {
    const session = loadAdminAuthSession()
    if (!session?.account?.id) {
      setStatus('请先登录再创建投影', 'warning')
      return
    }

    if (!isValidProjectionName(sanitizedProjectionName.value)) {
      setStatus('投影名称仅支持英文字母和数字', 'warning')
      return
    }

    const availability = await checkProjectionNameAvailability(
      spaceName,
      sanitizedProjectionName.value,
      session,
    )
    if (!availability?.available) {
      setStatus('已存在同名投影，请换一个名字', 'warning')
      return
    }

    setStatus('正在创建投影...', 'neutral')
    isApplying.value = true

    try {
      let thumbnailDataUrl
      try {
        thumbnailDataUrl = await schematicRendererCanvasRef.value?.capturePreviewThumbnail?.({
          width: 640,
          height: 360,
          quality: 0.82,
        })
        if (!thumbnailDataUrl) {
          throw new Error('真实预览尚未就绪')
        }
      }
      catch (error) {
        throw new Error(`封面生成失败，尚未创建投影。文件已保留，请等待模型显示后重新点击创建：${error?.message || '请保持页面可见后重试'}`)
      }

      const projectionSpawnPoint = resolveProjectionSpawnPointFromSelection()
      const projectionBaseConfig = normalizeBackendWorldConfig({
        ...DEFAULT_BACKEND_WORLD_CONFIG,
        player: {
          ...DEFAULT_BACKEND_WORLD_CONFIG.player,
          ...configDraft.value?.player,
        },
        settings: {
          ...DEFAULT_BACKEND_WORLD_CONFIG.settings,
          cameraPreset: configDraft.value?.settings?.cameraPreset ?? DEFAULT_BACKEND_WORLD_CONFIG.settings.cameraPreset,
          visualPreset: configDraft.value?.settings?.visualPreset ?? DEFAULT_BACKEND_WORLD_CONFIG.settings.visualPreset,
          portalLinks: {
            ...DEFAULT_BACKEND_WORLD_CONFIG.settings.portalLinks,
            ...(configDraft.value?.settings?.portalLinks || {}),
          },
          redstoneArchive: {
            ...DEFAULT_BACKEND_WORLD_CONFIG.settings.redstoneArchive,
            ...(configDraft.value?.settings?.redstoneArchive || {}),
          },
          chunk: {
            ...DEFAULT_BACKEND_WORLD_CONFIG.settings.chunk,
            ...(configDraft.value?.settings?.chunk || {}),
          },
          // New projection worlds must start from a visible baseline instead of
          // inheriting arbitrary ambient/light overrides from the current world.
          environment: {
            ...DEFAULT_BACKEND_WORLD_CONFIG.settings.environment,
          },
        },
        ui: {
          ...DEFAULT_BACKEND_WORLD_CONFIG.ui,
          ...(configDraft.value?.ui || {}),
          pauseMenu: {
            ...DEFAULT_BACKEND_WORLD_CONFIG.ui.pauseMenu,
            ...(configDraft.value?.ui?.pauseMenu || {}),
          },
          controls: {
            ...DEFAULT_BACKEND_WORLD_CONFIG.ui.controls,
            ...(configDraft.value?.ui?.controls || {}),
          },
        },
      })
      const projectionConfig = normalizeBackendWorldConfig({
        ...projectionBaseConfig,
        player: {
          ...projectionBaseConfig.player,
          ...(projectionSpawnPoint ? { spawnPoint: projectionSpawnPoint } : {}),
        },
      })

      // 创建 Gallery Item
      const payload = await createGalleryItem({
        spaceName,
        title: ensureProjectionDisplayName(schematicProjectionName.value, schematicPreview.value?.name || 'World'),
        description: '',
        file: schematicSourceFile.value,
        schematic: schematicPreview.value,
        previewModel: schematicPreview.value,
        placement: {
          offset: {
            x: 0,
            y: normalizeSchematicOffsetY(schematicOffsetY.value),
            z: 0,
          },
        },
        redstoneSwitch: normalizeRedstoneSwitch(redstoneSwitch.value),
        visibility: schematicVisibility.value,
        thumbnailSky: thumbnailSky.value,
        thumbnailDataUrl,
        projectionName: sanitizedProjectionName.value,
        session,
      })

      const projectionRouteId = payload?.item?.projectionSlug || payload?.item?.id
      if (projectionRouteId) {
        let savedProjectionConfig = null
        try {
          savedProjectionConfig = await saveBackendWorldConfigRemote(
            projectionConfig,
            currentAccountId.value,
            {
              spaceName,
              projectionId: projectionRouteId,
            },
          )
        }
        catch {
          savedProjectionConfig = saveAdminWorldConfig(
            projectionConfig,
            currentAccountId.value,
            {
              spaceName,
              projectionId: projectionRouteId,
            },
          )
        }

        if (savedProjectionConfig) {
          markSaved(savedProjectionConfig)
        }

        setStatus('投影已创建，正在进入世界。', 'success')
        const targetUrl = buildSpaceProjectionUrl(spaceName, projectionRouteId)
        navigateToUrl(targetUrl)
        return
      }
      else {
        throw new Error('创建投影失败')
      }
    }
    catch (error) {
      setStatus(
        error?.message === 'projection_name_exists'
          ? '已存在同名投影，请换一个名字'
          : `创建投影失败: ${error.message}`,
        'warning',
      )
      return
    }
    finally {
      isApplying.value = false
    }
  }

  // 下面是原有的应用原理图逻辑（投影视图中执行）
  isApplying.value = true
  schematicApplyProgress.value = {
    phase: 'prepare',
    progress: 0,
    processedBlocks: 0,
    totalBlocks: schematicPreview.value?.blockCount || 0,
  }
  try {
    const offset = {
      x: 0,
      y: normalizeSchematicOffsetY(schematicOffsetY.value),
      z: 0,
    }
    const runtimeConfig = normalizeBackendWorldConfig(configDraft.value)

    const resultPromise = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('原理图应用超时，请重试'))
      }, 120000)

      emitter.once('schematic:apply-result', (payload) => {
        clearTimeout(timeout)
        resolve(payload)
      })
    })

    emitter.emit('schematic:apply-request', {
      offset,
      spawnPoint: {
        ...runtimeConfig.player.spawnPoint,
      },
      movePlayerToSpawn: true,
      options: {
        replaceWorld: true,
        persistModifications: true,
      },
    })

    const payload = await resultPromise
    if (!payload?.ok) {
      throw new Error(payload?.error || '原理图应用失败')
    }

    const result = payload.result
    const renderMode = result?.importDiagnostics?.renderMode || 'minecraft-native'
    const persistenceSaved = result?.persistenceSaved !== false
    const minPlacedY = (schematicPreview.value?.yStats?.minY ?? 0) + offset.y
    if (minPlacedY < 0) {
      setStatus(
        `应用完成：放置 ${result.placed}，替换 ${result.replaced}，跳过 ${result.skipped}（其中越界 ${result.skippedOutOfHeight || 0}），渲染模式 ${renderMode}，注意最小Y=${minPlacedY} 低于 0`,
        'warning',
      )
      return
    }

    setStatus(
      `应用完成：放置 ${result.placed}，替换 ${result.replaced}，跳过 ${result.skipped}，清空区块 ${result.worldClearedChunks || 0}，涉及 ${result.touchedChunks} 个区块，渲染模式 ${renderMode}${result?.spawnPoint ? `，出生点 ${result.spawnPoint.x}, ${result.spawnPoint.y}, ${result.spawnPoint.z}` : ''}`,
      persistenceSaved ? 'success' : 'warning',
    )

    // 自动跳转到游戏视图
    if (spaceName && projectionId) {
      setTimeout(() => {
        const gameUrl = buildSpaceProjectionUrl(spaceName, projectionId)
        navigateToUrl(gameUrl)
      }, 500)
    }

    if (!persistenceSaved) {
      setStatus('应用完成但远端持久化失败（请检查 KV 写入限制/绑定）', 'warning')
    }
  }
  catch (error) {
    setStatus(`应用失败: ${error.message}`, 'warning')
  }
  finally {
    isApplying.value = false
    if (schematicApplyProgress.value) {
      schematicApplyProgress.value = {
        ...schematicApplyProgress.value,
        phase: 'done',
        progress: 1,
      }
    }

    setTimeout(() => {
      if (!isApplying.value) {
        schematicApplyProgress.value = null
      }
    }, 1200)
  }
}

function setProjectionSpawnPreset() {
  projectionSpawnSelection.value = {
    type: 'bounds-center-top',
  }
  const spawnPoint = syncDraftSpawnPointFromSelection()
  if (!spawnPoint) {
    setStatus('当前原理图还没有可用于计算出生点的边界', 'warning')
    return
  }

  setStatus(`已将出生点设置到投影顶部中心 (${spawnPoint.x}, ${spawnPoint.y}, ${spawnPoint.z})`, 'success')
}

function setProjectionSpawnFromPreviewBlock(payload) {
  const x = Number(payload?.x)
  const y = Number(payload?.y)
  const z = Number(payload?.z)

  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    setStatus('当前高亮方块没有可用坐标，暂时无法设置出生点', 'warning')
    return
  }

  projectionSpawnSelection.value = {
    type: 'block',
    x,
    y,
    z,
  }
  const spawnPoint = syncDraftSpawnPointFromSelection()
  if (!spawnPoint) {
    setStatus('当前高亮方块没有可用坐标，暂时无法设置出生点', 'warning')
    return
  }
  setStatus(`已将出生点设置到方块 (${x}, ${y}, ${z}) 上方 (${spawnPoint.x}, ${spawnPoint.y}, ${spawnPoint.z})`, 'success')
}

function resetRedstoneSwitch() {
  redstoneSwitch.value = null
  isPickingRedstoneSwitch.value = false
  redstoneSwitchStatus.value = { text: '', warning: false }
}

function toggleRedstoneSwitchPicking() {
  isPickingRedstoneSwitch.value = !isPickingRedstoneSwitch.value
}

function describeRedstoneSwitch(position, summary) {
  const label = SWITCH_INPUTS[summary.switchType]?.[0]
  const version = summary.sourceRelease ? `原理图来自 Java ${summary.sourceRelease}，按 ${summary.minecraftVersion} 规则模拟。` : ''
  const warnings = [...Object.keys(summary.unsupportedBlocks || {}), ...(summary.unsupportedEvents || [])]
  const caveat = warnings.length ? `。模拟未实现的行为或方块有 ${warnings.join('、')}` : ''
  if (summary.mode === 'machine') {
    const start = position ? `由${label}触发` : '从原理图保存状态启动'
    return `${version}${start}，已运行 ${summary.totalTicks} 刻，记录到 ${summary.changeCount} 次方块变化${caveat}`
  }
  const ticks = segment => segment.toTick - segment.fromTick
  const behavior = summary.mode === 'pulse'
    ? `操作一次后机器运行 ${ticks(summary.segments.pulse)} 刻并自动复位`
    : `第一次操作 ${ticks(summary.segments.open)} 刻，再操作一次 ${ticks(summary.segments.close)} 刻后回到原状`
  return `${version}已标记${label} (${position.x}, ${position.y}, ${position.z})，动作往返检查通过，${behavior}${caveat}。请进入投影检查门洞是否完全打开和关闭`
}

async function markRedstoneSwitchFromPreviewBlock(payload) {
  isPickingRedstoneSwitch.value = false
  const position = {}
  for (const axis of ['x', 'y', 'z']) {
    // 拾取到的坐标带着预览偏移，开关要记在原理图自身的坐标系里
    position[axis] = Math.round(Number(payload?.[axis]) - Number(payload?.previewOffset?.[axis] || 0))
  }
  const file = schematicSourceFile.value
  if (!['x', 'y', 'z'].every(axis => Number.isFinite(position[axis])) || !file) {
    redstoneSwitchStatus.value = { text: '当前高亮方块没有可用坐标，无法标记开关', warning: true }
    return
  }

  const block = schematicService.getBlockAtRuntimePosition(position, schematicObject.value)
  if (!resolveSwitchType(block?.name)) {
    redstoneSwitchStatus.value = {
      text: '请选择能触发机器的元件，例如拉杆、按钮、压力板、标靶或幽匿感测体。已保留之前的标记',
      warning: true,
    }
    return
  }

  await checkRedstoneRecording(position)
}

async function checkRedstoneRecording(position) {
  const file = schematicSourceFile.value
  if (!file || isCheckingRedstoneSwitch.value) {
    return
  }
  isPickingRedstoneSwitch.value = false
  isCheckingRedstoneSwitch.value = true
  redstoneSwitchStatus.value = { text: '正在试运行原理图…', warning: false }
  try {
    const { summary } = await simulateSwitchReplay({
      buffer: await file.arrayBuffer(),
      fileName: file.name || schematicFile.value || '',
      position,
      recording: redstoneRecording.value,
      durationTicks: machineSeconds.value * 20,
    })
    if (file !== schematicSourceFile.value) {
      return
    }
    redstoneSwitch.value = {
      position,
      recording: redstoneRecording.value,
      durationTicks: machineSeconds.value * 20,
      initialState: redstoneSwitch.value?.initialState || 'closed',
      mode: summary.mode,
    }
    redstoneSwitchStatus.value = { text: describeRedstoneSwitch(position, summary), warning: !!summary.unsupportedEvents?.length || Object.keys(summary.unsupportedBlocks || {}).length > 0 }
  }
  catch (error) {
    if (file !== schematicSourceFile.value) {
      return
    }
    redstoneSwitch.value = null
    redstoneSwitchStatus.value = { text: `模拟未通过，没有记录开关：${error?.message || '未知错误'}`, warning: true }
  }
  finally {
    isCheckingRedstoneSwitch.value = false
  }
}

function handlePreviewBlockPicked(payload) {
  if (isPickingRedstoneSwitch.value) {
    void markRedstoneSwitchFromPreviewBlock(payload)
    return
  }
  setProjectionSpawnFromPreviewBlock(payload)
}

onMounted(async () => {
  emitter.on('schematic:apply-progress', onSchematicApplyProgress)

  await restorePersistedSchematic()
  await loadCurrentResourcePackInfo()

  if (isAuthenticated.value) {
    await loadCurrentConfig()
  }
})

watch(currentAccountId, async (nextId, previousId) => {
  if (!nextId || nextId === previousId) {
    return
  }
  await hydrateCurrentAccountData()
})

onBeforeUnmount(() => {
  emitter.off('schematic:apply-progress', onSchematicApplyProgress)
})
</script>

<template>
  <div class="admin-overlay">
    <!-- 认证守卫 -->
      <div v-if="!isAuthenticated" class="auth-modal">
        <div class="auth-container">
          <h2>管理后台</h2>
          <div class="oauth-actions">
            <button
            v-for="provider in authProviders"
            :key="provider.id"
            class="btn primary oauth-btn"
            :disabled="isAuthenticating"
            @click="handleProviderAuth(provider.id)"
          >
            <span class="oauth-btn-inner">
              <span class="oauth-icon" :class="`is-${provider.id}`" aria-hidden="true">
                <ProviderIcon :provider="provider.id" />
              </span>
              <span>{{ isAuthenticating ? '登录中...' : `使用 ${provider.label} 登录` }}</span>
            </span>
            </button>
          </div>
          <p v-if="authError" class="error">
            {{ authError }}
          </p>
          <div class="auth-actions">
            <button class="btn ghost" @click="backToGame">
              返回
            </button>
          </div>
        </div>
      </div>

    <!-- 管理后台界面 -->
    <div v-else class="admin-shell">
      <header class="admin-header">
        <h2>控制台</h2>
        <div class="header-right">
          <span v-if="currentAccountDisplay" class="current-account">当前账户：{{ currentAccountDisplay }}</span>
          <span class="dirty" :class="{ active: isDirty }">{{ isDirty ? '未保存' : '已保存' }}</span>
          <button class="btn ghost" @click="backToGame">
            返回
          </button>
          <button class="btn" @click="resetToDefaultTemplate">
            默认模板
          </button>
          <button class="btn primary" :disabled="isApplying" @click="applyConfig">
            {{ isApplying ? '保存中...' : '保存设置' }}
          </button>
        </div>
      </header>

      <div v-if="statusText" class="status" :class="statusType">
        {{ statusText }}
      </div>

      <div class="settings-panel">
        <section class="setting-section">
          <h3>界面设置</h3>
          <div class="setting-row toggles">
            <label><input v-model="configDraft.ui.pauseMenu.showSettings" type="checkbox">显示设置按钮</label>
            <label><input v-model="configDraft.ui.pauseMenu.showSkins" type="checkbox">显示皮肤按钮</label>
          </div>
        </section>

        <section class="setting-section">
          <h3>玩家设置</h3>
          <div class="setting-row">
            <label class="full">
              视距
              <div class="range-wrap range-wrap-compact">
                <input v-model.number="configDraft.settings.chunk.viewDistance" min="1" max="8" step="1" type="range">
                <span class="slider-value">{{ formatSliderDisplay(configDraft.settings.chunk.viewDistance, 8) }}</span>
              </div>
            </label>
          </div>
          <div class="setting-row toggles">
            <label><input v-model="configDraft.player.flight.groundWalkAnimationWhenMoving" type="checkbox">飞行移动模拟地面行走动画</label>
          </div>
          <div class="setting-row toggles">
            <label><input v-model="configDraft.ui.controls.allowFlightToggle" type="checkbox">允许切换飞行（F）</label>
            <label><input v-model="configDraft.ui.controls.allowPerspectiveToggle" type="checkbox">允许切换第一/第三人称（Y）</label>
          </div>
        </section>

        <section class="setting-section">
          <h3>世界设置</h3>
          <div class="setting-row grid-three">
            <label>
              高度上限(16-256)
              <div class="range-wrap">
                <input v-model.number="configDraft.settings.chunk.height" min="16" max="256" step="1" type="range">
                <span class="slider-value">{{ formatSliderDisplay(configDraft.settings.chunk.height, 256) }}</span>
              </div>
            </label>
            <label>
              视距
              <div class="range-wrap">
                <input v-model.number="configDraft.settings.chunk.viewDistance" min="1" max="8" step="1" type="range">
                <span class="slider-value">{{ formatSliderDisplay(configDraft.settings.chunk.viewDistance, 8) }}</span>
              </div>
            </label>
            <label>
              卸载缓冲
              <div class="range-wrap">
                <input v-model.number="configDraft.settings.chunk.unloadPadding" min="0" max="8" step="1" type="range">
                <span class="slider-value">{{ formatSliderDisplay(configDraft.settings.chunk.unloadPadding, 8) }}</span>
              </div>
            </label>
          </div>
          <div class="setting-row grid-three">
            <label>
              阳光强度
              <div class="range-wrap">
                <input v-model.number="configDraft.settings.environment.sunIntensity" min="0" max="5" step="0.05" type="range">
                <span class="slider-value">{{ formatSliderDisplay(configDraft.settings.environment.sunIntensity, 5, 2) }}</span>
              </div>
            </label>
            <label>
              当前时间
              <div class="range-wrap">
                <input v-model.number="configDraft.settings.environment.timeOfDay" min="0" max="1" step="0.001" type="range">
                <span class="slider-value">{{ formatTimeOfDayLabel(configDraft.settings.environment.timeOfDay) }}</span>
              </div>
            </label>
            <label>
              雾浓度
              <div class="range-wrap">
                <input v-model.number="configDraft.settings.environment.fogDensity" min="0" max="0.05" step="0.001" type="range">
                <span class="slider-value">{{ formatSliderDisplay(configDraft.settings.environment.fogDensity, 0.05, 3) }}</span>
              </div>
            </label>
          </div>
          <div class="setting-row grid-three">
            <label>
              环境光
              <div class="range-wrap">
                <input v-model.number="configDraft.settings.environment.ambientIntensity" min="0" max="3" step="0.05" type="range">
                <span class="slider-value">{{ formatSliderDisplay(configDraft.settings.environment.ambientIntensity, 3, 2) }}</span>
              </div>
            </label>
            <label class="toggle-field">
              时间流逝
              <span><input v-model="configDraft.settings.environment.timeAutoPlay" type="checkbox"> 自动推进昼夜循环</span>
            </label>
            <div />
          </div>
          <div class="subsection-title">
            传送门跳转
          </div>
          <div class="setting-row grid-three">
            <label class="full">
              地狱传送门 URL
              <input
                v-model.trim="configDraft.settings.portalLinks.netherPortalUrl"
                placeholder="https://example.com/nether 或 /yourspace/worlds/demo"
                type="text"
              >
            </label>
            <label class="full">
              末地传送门 URL
              <input
                v-model.trim="configDraft.settings.portalLinks.endPortalUrl"
                placeholder="https://example.com/end 或 /yourspace/worlds/demo"
                type="text"
              >
            </label>
            <div />
          </div>
          <p class="schematic-preview-hint">
            玩家身体触碰到对应传送门方块时会跳转。留空则不触发，支持站内路径或完整网址。
          </p>
          <div class="subsection-title">
            红石档案回放
          </div>
          <div class="setting-row grid-three">
            <label class="full">
              回放文件 URL
              <input
                v-model.trim="configDraft.settings.redstoneArchive.replayUrl"
                placeholder="/redstone-archive/example.replay.json"
                type="text"
              >
            </label>
            <div />
            <div />
          </div>
          <p class="schematic-preview-hint">
            回放文件由 redstone-rs 场景生成，进入投影后可播放、逐刻查看和拖动时间线。
          </p>
          <div class="setting-row setting-row-spacer-top setting-preset-row">
            <span class="row-label">相机风格</span>
            <div class="option-group">
              <button
                v-for="option in cameraPresetOptions"
                :key="`camera-${option}`"
                class="option-btn"
                :class="{ active: configDraft.settings.cameraPreset === option }"
                @click="configDraft.settings.cameraPreset = option"
              >
                {{ option }}
              </button>
            </div>
          </div>
          <div class="setting-row setting-preset-row">
            <span class="row-label">速度线</span>
            <div class="option-group">
              <button
                v-for="option in visualPresetOptions"
                :key="`visual-${option}`"
                class="option-btn"
                :class="{ active: configDraft.settings.visualPreset === option }"
                @click="configDraft.settings.visualPreset = option"
              >
                {{ option }}
              </button>
            </div>
          </div>

          <div class="subsection-title">
            Minecraft 资源包
          </div>
          <div class="setting-row">
            <input
              :disabled="isSavingResourcePack"
              accept=".zip,.mcpack,.pack"
              type="file"
              @change="handleResourcePackFileSelect"
            >
          </div>
          <div class="setting-row resource-pack-row">
            <div class="resource-pack-card">
              <strong>{{ resourcePackInfo?.fileName || '当前使用内置 Minecraft 资源包' }}</strong>
              <span v-if="resourcePackInfo">
                {{ ((resourcePackInfo.size || 0) / 1024 / 1024).toFixed(2) }} MB · {{ new Date(resourcePackInfo.updatedAt || Date.now()).toLocaleString('zh-CN', { hour12: false }) }}
              </span>
              <span v-else>
                上传后会同时影响管理页预览和进入世界后的建筑材质。
              </span>
            </div>
            <div class="preview-actions-right">
              <button class="btn ghost" :disabled="!resourcePackInfo" @click="clearCurrentResourcePack">
                恢复内置资源包
              </button>
            </div>
          </div>

          <div class="subsection-title">
            导入 Minecraft 投影或录像
          </div>
          <div class="setting-row">
            <input
              type="file"
              accept=".litematic,.schem,.schematic,.bp,.mcpr"
              :disabled="isParsingSchematic"
              @change="handleSchematicFileSelect"
            >
          </div>
          <p class="schematic-preview-hint">
            支持 Litematica .litematic、Sponge .schem、MCEdit .schematic、Axiom .bp（Version 0），以及 ReplayMod 原始录像 .mcpr。
          </p>
          <ReplayModImport v-if="replayFile" :file="replayFile" @clear="replayFile = null" />

          <div v-if="schematicFile && !replayFile" class="schematic-preview">
            <div class="preview-info">
              <label class="preview-info-field preview-info-field-name">
                <strong>投影名</strong>
                <input
                  v-model="schematicProjectionName"
                  maxlength="48"
                  placeholder="仅英文字母和数字"
                  type="text"
                  @input="schematicProjectionName = sanitizeProjectionNameInput(schematicProjectionName)"
                >
              </label>
              <div v-if="schematicPreview" class="preview-info-field">
                <strong>作者</strong>
                <span>{{ schematicPreview.author || 'Unknown' }}</span>
              </div>
            </div>

            <div class="setting-row">
              <span class="row-label">创建后可见性</span>
              <div class="option-group">
                <button
                  v-for="option in projectionVisibilityOptions"
                  :key="`projection-visibility-${option.value}`"
                  class="option-btn"
                  :class="{ active: schematicVisibility === option.value }"
                  @click="schematicVisibility = option.value"
                >
                  {{ option.label }}
                </button>
              </div>
              <div class="inline-help">
                <span class="inline-help-icon" aria-hidden="true">?</span>
                <span class="inline-help-tooltip">{{ projectionVisibilityHelpText }}</span>
              </div>
            </div>

            <ThumbnailSkyPicker v-if="!getActiveProjectionId()" v-model="thumbnailSky" :disabled="isApplying" />

            <div class="setting-row schematic-preview-row">
              <div class="schematic-preview-stage">
                <div class="preview-offset-overlay">
                  <span class="preview-offset-label">偏移 Y</span>
                  <div class="preview-offset-slider">
                    <input
                      v-model.number="schematicOffsetY"
                      class="vertical-range"
                      min="0"
                      max="100"
                      step="1"
                      type="range"
                    >
                    <span class="preview-offset-value">{{ formatSliderValue(schematicOffsetY) }}</span>
                  </div>
                </div>
                <div class="preview-spawn-overlay">
                  <span class="preview-spawn-label">SpawnPoint</span>
                  <div class="preview-spawn-value">{{ formattedProjectionSpawnPoint }}</div>
                </div>
                <SchematicRendererCanvas
                  ref="schematicRendererCanvasRef"
                  v-if="schematicObject"
                  :display-name="previewProjectionDisplayName"
                  :preview-metadata="schematicPreview"
                  :thumbnail-sky="getActiveProjectionId() ? '' : thumbnailSky"
                  :resource-pack-signature="resourcePackSignature"
                  :schematic="schematicObject"
                  :source-file="schematicSourceFile"
                  :preview-offset="{ x: 0, y: schematicOffsetY, z: 0 }"
                  empty-label="真实渲染预览会显示在这里"
                  @block-picked="handlePreviewBlockPicked"
                />
                <div v-else class="schematic-preview-placeholder">
                  {{ isParsingSchematic ? '正在解析原理图...' : '暂无可渲染的原理图' }}
                </div>
              </div>
            </div>

            <p class="schematic-preview-hint" :class="{ warning: isPickingRedstoneSwitch }">
              {{ isPickingRedstoneSwitch
                ? '双击要触发的元件，例如拉杆、压力板、标靶或幽匿感测体。'
                : '鼠标移到高亮方块后双击，可直接把该方块上方设置为出生点。' }}
            </p>

            <div class="setting-row">
              <label class="row-label" for="redstone-recording">红石模拟</label>
              <div class="option-group">
                <select id="redstone-recording" v-model="redstoneRecording" class="option-btn" :disabled="isCheckingRedstoneSwitch" @change="resetRedstoneSwitch">
                  <option value="door">开关门</option>
                  <option value="machine">运行机器</option>
                </select>
                <select v-if="redstoneRecording === 'machine'" v-model.number="machineSeconds" class="option-btn" aria-label="模拟时长" :disabled="isCheckingRedstoneSwitch" @change="resetRedstoneSwitch">
                  <option v-for="seconds in [10, 30, 60, 120]" :key="seconds" :value="seconds">{{ seconds }} 秒</option>
                </select>
                <button v-if="redstoneRecording === 'machine'" class="option-btn" :disabled="isCheckingRedstoneSwitch" @click="checkRedstoneRecording(null)">
                  从原始状态启动
                </button>
                <button
                  class="option-btn"
                  :class="{ active: isPickingRedstoneSwitch }"
                  :disabled="isCheckingRedstoneSwitch"
                  @click="toggleRedstoneSwitchPicking"
                >
                  {{ isPickingRedstoneSwitch ? '取消标记' : redstoneSwitch ? '重新标记开关' : '标记开关' }}
                </button>
                <button v-if="redstoneSwitch" class="option-btn" :disabled="isCheckingRedstoneSwitch" @click="resetRedstoneSwitch">
                  移除标记
                </button>
              </div>
              <div class="inline-help">
                <span class="inline-help-icon" aria-hidden="true">?</span>
                <span class="inline-help-tooltip">开关门会检查门能否复位。时钟、飞行器和消耗物品的机关可以选运行机器。标靶按箭中靶心触发，感测体按脚步触发，避雷针按遭雷击触发。</span>
              </div>
            </div>

            <div v-if="redstoneSwitch && redstoneSwitch.mode === 'toggle'" class="setting-row">
              <span class="row-label">原理图里门现在是</span>
              <div class="option-group">
                <button
                  v-for="option in redstoneDoorStateOptions"
                  :key="`redstone-door-state-${option.value}`"
                  class="option-btn"
                  :class="{ active: redstoneSwitch.initialState === option.value }"
                  @click="redstoneSwitch.initialState = option.value"
                >
                  {{ option.label }}
                </button>
              </div>
            </div>

            <p v-if="redstoneSwitchStatus.text" class="schematic-preview-hint" :class="{ warning: redstoneSwitchStatus.warning }">
              {{ redstoneSwitchStatus.text }}
            </p>

            <div class="preview-actions-right" style="margin-top: 12px;">
              <button class="btn primary" :disabled="isApplying" @click="applySchematic">
                {{ isApplying ? '应用中...' : '应用原理图' }}
              </button>
              <button class="btn ghost" :disabled="!schematicPlacedBounds" @click="setProjectionSpawnPreset">
                使用投影顶部中心作为出生点
              </button>
              <button class="btn ghost" @click="clearSchematicFile">
                清除
              </button>
            </div>

            <div v-if="schematicApplyProgress" class="schematic-progress">
              <div class="schematic-progress-head">
                <span>{{ schematicProgressLabel }}</span>
                <span>{{ schematicProgressPercent }}%</span>
              </div>
              <div class="schematic-progress-track">
                <div class="schematic-progress-fill" :style="{ width: `${schematicProgressPercent}%` }" />
              </div>
              <div class="schematic-progress-meta">
                {{ schematicApplyProgress.processedBlocks || 0 }} / {{ schematicApplyProgress.totalBlocks || 0 }}
              </div>
            </div>
          </div>

        </section>
      </div>

      <footer class="admin-footer">
        <RedstoneCredits variant="inline" />
      </footer>
    </div>
  </div>
</template>

<style scoped>
.admin-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.6);
  backdrop-filter: blur(4px);
  z-index: 300;
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 20px;
  font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
}

.admin-overlay * {
  font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
}

.auth-modal {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.8);
  backdrop-filter: blur(4px);
  z-index: 320;
  display: flex;
  justify-content: center;
  align-items: center;
}

.auth-container {
  background: var(--rs-bg-1);
  border: 1px solid var(--rs-line-strong);
  box-shadow: 0 20px 80px rgba(0, 0, 0, 0.6);
  border-radius: 12px;
  padding: 32px;
  width: min(380px, 90vw);
  text-align: center;
  color: var(--rs-text);
}

.auth-container h2 {
  margin: 0 0 8px;
  font-size: 22px;
  font-weight: 600;
}

.auth-container p {
  margin: 0 0 24px;
  font-size: 13px;
  color: var(--rs-text-2);
}

.oauth-actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 12px;
}

.oauth-btn {
  width: 100%;
}

.oauth-btn-inner {
  display: inline-flex;
  align-items: center;
  justify-content: flex-start;
  gap: 10px;
  width: 100%;
}

.oauth-icon {
  width: 18px;
  height: 18px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 18px;
}

.oauth-icon svg {
  width: 100%;
  height: 100%;
  display: block;
}

.oauth-icon.is-github {
  color: #111827;
}

.auth-container input {
  width: 100%;
  border: 1px solid var(--rs-line-strong);
  background: var(--rs-bg-3);
  color: var(--rs-text);
  border-radius: 6px;
  padding: 10px 12px;
  font-size: 14px;
  margin-bottom: 12px;
}

.auth-container input::placeholder {
  color: var(--rs-text-2);
}

.auth-container input:focus {
  outline: none;
  border-color: var(--rs-text);
}

.error {
  color: var(--rs-red);
  font-size: 12px;
  margin-bottom: 12px;
}

.auth-actions {
  display: flex;
  gap: 8px;
  justify-content: center;
}

.auth-actions .btn {
  min-width: 120px;
}

.admin-shell {
  width: min(1080px, 96vw);
  max-height: calc(100vh - 40px);
  background: var(--rs-bg-1);
  border: 1px solid var(--rs-line-strong);
  box-shadow: 0 12px 60px rgba(0, 0, 0, 0.55);
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  color: var(--rs-text);
  overflow: hidden;
}

.admin-header {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  padding: 16px 18px;
  border-bottom: 1px solid var(--rs-line-strong);
}

.admin-header h2 {
  margin: 0;
  font-size: 24px;
}

.current-account {
  overflow-wrap: anywhere;
  font-size: 13px;
  color: var(--rs-text-2);
}

.header-right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.dirty {
  font-size: 12px;
  border: 1px solid var(--rs-line-strong);
  padding: 4px 8px;
  border-radius: 999px;
  color: var(--rs-emerald);
}

.dirty.active {
  color: var(--rs-lamp);
}

.status {
  margin: 10px 18px 0;
  padding: 8px 10px;
  border-radius: 8px;
  font-size: 13px;
}

.status.success {
  background: rgba(16, 185, 129, 0.2);
  color: var(--rs-emerald);
}

.status.warning {
  background: rgba(245, 158, 11, 0.2);
  color: var(--rs-lamp);
}

.status.neutral {
  background: rgba(148, 163, 184, 0.2);
  color: var(--rs-text);
}

.toolbar {
  margin: 12px 18px 0;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.btn {
  border: 1px solid var(--rs-line-strong);
  background: var(--rs-bg-3);
  color: var(--rs-text);
  padding: 6px 12px;
  font-size: 13px;
  border-radius: 6px;
  cursor: pointer;
}

.btn:hover {
  background: var(--rs-line-strong);
}

.btn.primary {
  background: var(--rs-text);
  border-color: var(--rs-text);
  color: var(--rs-bg-1);
}

.btn.primary:hover {
  background: var(--rs-red);
}

.btn.danger {
  background: rgba(220, 38, 38, 0.3);
  border-color: rgba(220, 38, 38, 0.65);
  color: var(--rs-red);
}

.btn.ghost {
  background: transparent;
}

.btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.settings-panel {
  margin: 12px 18px 18px;
  overflow: auto;
  border-top: 1px solid var(--rs-bg-3);
  padding-top: 8px;
  scrollbar-width: thin;
  scrollbar-color: rgba(148, 163, 184, 0.5) var(--rs-bg-3);
}

.settings-panel::-webkit-scrollbar {
  width: 10px;
  height: 10px;
}

.settings-panel::-webkit-scrollbar-track {
  background: var(--rs-bg-3);
  border-radius: 999px;
}

.settings-panel::-webkit-scrollbar-thumb {
  background: rgba(148, 163, 184, 0.45);
  border-radius: 999px;
  border: 2px solid var(--rs-bg-3);
}

.settings-panel::-webkit-scrollbar-thumb:hover {
  background: rgba(148, 163, 184, 0.65);
}

/* Pinned under the scrollable settings, so the attribution never scrolls away. */
.admin-footer {
  flex: none;
  padding: 10px 18px 12px;
  border-top: 1px solid var(--rs-bg-3);
  color: var(--rs-text-2);
}

.setting-section {
  padding: 14px 0;
  border-bottom: 1px solid var(--rs-line-strong);
}

.setting-section h3 {
  margin: 0 0 12px;
  font-size: 30px;
  font-weight: 700;
  color: var(--rs-text);
}

.setting-row {
  display: flex;
  gap: 10px;
  margin-bottom: 10px;
  align-items: center;
  width: 100%;
  max-width: 100%;
}

.setting-row:last-child {
  margin-bottom: 0;
}

.setting-row-spacer-top {
  margin-top: 14px;
}

.setting-preset-row {
  align-items: flex-start;
}

.grid-three {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  width: 100%;
}

.grid-three > label {
  min-width: 0;
}

.full {
  width: 100%;
}

label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  color: var(--rs-text-2);
}

input,
select {
  border: 1px solid var(--rs-line-strong);
  background: var(--rs-bg-3);
  color: var(--rs-text);
  border-radius: 6px;
  padding: 8px 10px;
  font-size: 13px;
  box-sizing: border-box;
}

input[type='number'],
input[type='text'] {
  width: min(100%, 260px);
}

label.full input[type='number'],
label.full input[type='text'] {
  width: 100%;
}

input[type='range'] {
  width: 100%;
  padding: 0;
  margin: 0;
  border: none;
  background: transparent;
  flex: 1 1 auto;
}

input[type='checkbox'] {
  width: auto;
}

input::placeholder {
  color: var(--rs-text-2);
}

.row-label {
  width: 110px;
  color: var(--rs-text);
  font-size: 14px;
  flex-shrink: 0;
  padding-top: 6px;
}

.setting-preset-row .option-group {
  flex: 1 1 auto;
}

.inline-help {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-left: 4px;
}

.inline-help-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 999px;
  background: #f59e0b;
  color: #111827;
  font-size: 11px;
  font-weight: 700;
  cursor: help;
  box-shadow: 0 0 0 1px rgba(245, 158, 11, 0.35);
}

.inline-help-tooltip {
  position: absolute;
  left: 50%;
  bottom: calc(100% + 10px);
  transform: translateX(-50%);
  width: max-content;
  max-width: 220px;
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid rgba(245, 158, 11, 0.35);
  background: rgba(15, 23, 42, 0.96);
  color: var(--rs-text);
  font-size: 12px;
  line-height: 1.45;
  box-shadow: 0 16px 36px rgba(15, 23, 42, 0.35);
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transition: opacity 0.16s ease, visibility 0.16s ease;
}

.inline-help:hover .inline-help-tooltip,
.inline-help:focus-within .inline-help-tooltip {
  opacity: 1;
  visibility: visible;
}

.warning-text {
  margin: 0 0 10px;
  color: var(--rs-red);
  font-size: 12px;
}

.range-wrap {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
}

.range-wrap-compact input[type='range'] {
  flex: 0 0 33.333%;
  max-width: 33.333%;
}

.slider-value {
  min-width: 92px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: var(--rs-text);
}

.subsection-title {
  margin: 8px 0 10px;
  font-size: 16px;
  font-weight: 600;
  color: var(--rs-text);
}

.option-group {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.option-group.small .option-btn {
  padding: 5px 10px;
  font-size: 12px;
}

.option-btn {
  border: 1px solid var(--rs-line-strong);
  background: var(--rs-bg-3);
  color: #d1d5db;
  padding: 6px 12px;
  border-radius: 10px;
  font-size: 14px;
  line-height: 1.2;
  cursor: pointer;
}

.option-btn.active {
  background: var(--rs-text);
  border-color: var(--rs-text);
  color: #082113;
}

.toggles {
  display: flex;
  flex-wrap: wrap;
}

.toggles label {
  flex-direction: row;
  align-items: center;
  gap: 8px;
  margin-right: 16px;
  white-space: nowrap;
}

.preview-actions-right {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.toggle-field span {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--rs-text);
}

.resource-pack-row {
  align-items: stretch;
}

.resource-pack-card {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 68px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  background: rgba(15, 23, 42, 0.4);
}

.resource-pack-card strong {
  color: var(--rs-text);
  font-size: 14px;
}

.resource-pack-card span {
  color: var(--rs-text-2);
  font-size: 12px;
  line-height: 1.5;
}

@media (max-width: 980px) {
  .admin-shell {
    width: 100%;
    max-height: 100vh;
    border-radius: 0;
  }

  .grid-three {
    grid-template-columns: 1fr;
  }

  .preview-info {
    grid-template-columns: 1fr;
  }

}

.schematic-preview {
  border: 1px solid rgba(94, 203, 149, 0.3);
  border-radius: 8px;
  padding: 12px;
  background: rgba(94, 203, 149, 0.05);
  margin-top: 12px;
}

.preview-info {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 12px;
  font-size: 13px;
  color: var(--rs-text-2);
}

.preview-info-field {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 88px;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid rgba(148, 163, 184, 0.14);
  background: rgba(15, 23, 42, 0.32);
}

.preview-info strong {
  color: var(--rs-text);
  font-size: 12px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.preview-info-field span {
  color: var(--rs-text);
  line-height: 1.45;
  word-break: break-word;
}

.preview-info-field-name input {
  width: 100%;
  min-width: 0;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  background: rgba(2, 6, 23, 0.52);
  color: var(--rs-text);
  font-size: 14px;
  outline: none;
}

.preview-info-field-name input:focus {
  border-color: rgba(94, 203, 149, 0.52);
  box-shadow: 0 0 0 1px rgba(94, 203, 149, 0.18);
}

.schematic-preview-row {
  margin-top: 12px;
}

.schematic-preview-stage {
  position: relative;
  width: min(100%, 960px);
  margin: 0 auto;
}

.preview-offset-overlay {
  position: absolute;
  top: 14px;
  left: 14px;
  z-index: 3;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 8px;
  border-radius: 10px;
  border: 1px solid rgba(148, 163, 184, 0.28);
  background: rgba(15, 23, 42, 0.78);
  backdrop-filter: blur(10px);
}

.preview-offset-label {
  font-size: 11px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--rs-text-2);
}

.preview-offset-slider {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.preview-offset-slider input[type='range'].vertical-range {
  -webkit-appearance: none;
  appearance: none;
  writing-mode: vertical-lr;
  direction: rtl;
  width: 16px;
  height: 184px;
  flex: none;
}

.preview-offset-value {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--rs-text);
}

.preview-spawn-overlay {
  position: absolute;
  top: 14px;
  right: 14px;
  z-index: 3;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  width: fit-content;
  max-width: min(72vw, 280px);
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid rgba(148, 163, 184, 0.28);
  background: rgba(15, 23, 42, 0.78);
  backdrop-filter: blur(10px);
}

.preview-spawn-label {
  width: 100%;
  text-align: center;
  font-size: 11px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--rs-text-2);
}

.preview-spawn-value {
  display: inline-flex;
  width: fit-content;
  max-width: 100%;
  padding: 9px 10px;
  border-radius: 10px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  background: rgba(2, 6, 23, 0.5);
  color: var(--rs-text);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.schematic-progress {
  margin-top: 10px;
  padding: 8px 10px;
  border: 1px solid rgba(94, 203, 149, 0.35);
  border-radius: 8px;
  background: rgba(16, 185, 129, 0.08);
}

.schematic-progress-head {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--rs-emerald);
}

.schematic-progress-track {
  margin-top: 6px;
  width: 100%;
  height: 8px;
  border-radius: 999px;
  background: rgba(148, 163, 184, 0.25);
  overflow: hidden;
}

.schematic-progress-fill {
  height: 100%;
  background: linear-gradient(90deg, #34d399 0%, #22c55e 100%);
  transition: width 0.15s linear;
}

.schematic-progress-meta {
  margin-top: 6px;
  font-size: 12px;
  color: var(--rs-text-2);
}

.schematic-preview-placeholder {
  border: 1px dashed rgba(148, 163, 184, 0.5);
  border-radius: 8px;
  color: var(--rs-text-2);
  font-size: 13px;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 320px;
  width: 100%;
  min-width: 0;
}

.schematic-preview-hint {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--rs-text-2);
}

.schematic-preview-hint.warning {
  color: var(--rs-lamp);
  background: rgba(251, 191, 36, 0.1);
  padding: 8px 12px;
  border-radius: 6px;
  border: 1px solid rgba(251, 191, 36, 0.2);
}

input[type='file'] {
  display: block;
  width: 100%;
  padding: 8px;
  border: 1px solid var(--rs-line-strong);
  border-radius: 6px;
  background: var(--rs-bg-3);
  color: var(--rs-text);
  font-size: 13px;
  cursor: pointer;
}

input[type='file']::file-selector-button {
  background: var(--rs-bg-2);
  border: none;
  color: var(--rs-text);
  padding: 6px 12px;
  border-radius: 4px;
  cursor: pointer;
  margin-right: 8px;
  font-size: 12px;
}

input[type='file']::file-selector-button:hover {
  background: var(--rs-bg-3);
}
</style>
