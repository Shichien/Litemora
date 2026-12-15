import { getAdminAuthToken } from '../auth/admin-auth.js'
import {
  ensureProjectionDisplayName,
  normalizeProjectionSlug,
} from '../utils/projection-name.js'
import { normalizeThumbnailSky } from './thumbnail-skies.js'

const PROJECTION_CACHE_PREFIX = 'mc-projection-cache'

function buildApiUrl(path, params = {}) {
  const url = new URL(path, window.location.origin)
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value))
    }
  })
  return `${url.pathname}${url.search}`
}

function buildHeaders(session = null, extraHeaders = {}) {
  const token = getAdminAuthToken(session)
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extraHeaders,
  }
}

function emitGalleryChanged(detail = {}) {
  if (typeof window === 'undefined') {
    return
  }

  window.dispatchEvent(new CustomEvent('gallery:changed', {
    detail: {
      ...detail,
      timestamp: Date.now(),
    },
  }))
}

function isLocalHostRuntime() {
  if (typeof window === 'undefined') {
    return false
  }

  const host = String(window.location.hostname || '').toLowerCase()
  return host === 'localhost' || host === '127.0.0.1'
}

function shouldUseMockGalleryApi() {
  return isLocalHostRuntime()
}

function arrayBufferToBase64(buffer) {
  if (!(buffer instanceof ArrayBuffer)) {
    return ''
  }

  const bytes = new Uint8Array(buffer)
  let binary = ''
  const chunkSize = 0x8000

  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, offset + chunkSize)
    binary += String.fromCharCode(...chunk)
  }

  return btoa(binary)
}

function normalizeProjectionIdentifier(value = '') {
  return String(value || '').trim().toLowerCase()
}

function normalizeProjectionVisibility(value = '') {
  return String(value || '').trim().toLowerCase() === 'private' ? 'private' : 'public'
}

function buildProjectionPreview({
  item = null,
  preview = null,
  previewModel = null,
  schematic = null,
} = {}) {
  const safePreview = preview && typeof preview === 'object'
    ? preview
    : (item?.preview && typeof item.preview === 'object' ? item.preview : null)
  const safePreviewModel = previewModel && typeof previewModel === 'object'
    ? previewModel
    : (item?.previewModel && typeof item.previewModel === 'object' ? item.previewModel : null)
  const safeSchematic = schematic && typeof schematic === 'object'
    ? schematic
    : (item?.schematic && typeof item.schematic === 'object' ? item.schematic : null)

  const bounds = safePreview?.bounds || safePreviewModel?.bounds || safeSchematic?.bounds || null
  const totalSolidBlocks = Number(
    safePreview?.totalSolidBlocks
    || safePreviewModel?.totalSolidBlocks
    || safeSchematic?.blockCount
    || 0,
  )

  return {
    totalSolidBlocks,
    sampled: Boolean(
      safePreview?.sampled
      ?? safePreviewModel?.sampled
      ?? (bounds && totalSolidBlocks > 0),
    ),
    bounds,
  }
}

function normalizeProjectionItemIdentifier(identifier = null) {
  if (identifier && typeof identifier === 'object') {
    const id = String(identifier.id || '').trim()
    const projectionSlug = String(identifier.projectionSlug || '').trim()
    return {
      itemId: id || projectionSlug,
      item: identifier,
    }
  }

  return {
    itemId: String(identifier || '').trim(),
    item: null,
  }
}

function getProjectionCacheKeys(spaceName = '', identifier = '') {
  const normalizedSpace = normalizeProjectionIdentifier(spaceName)
  const normalizedIdentifier = normalizeProjectionIdentifier(identifier)
  if (!normalizedSpace || !normalizedIdentifier) {
    return []
  }

  return [
    `${PROJECTION_CACHE_PREFIX}:space:${encodeURIComponent(normalizedSpace)}:projection:${encodeURIComponent(normalizedIdentifier)}`,
  ]
}

function saveProjectionCache(spaceName = '', item = null) {
  if (typeof window === 'undefined' || !item) {
    return
  }

  const identifiers = [item?.id, item?.projectionSlug]
    .map(value => normalizeProjectionIdentifier(value))
    .filter(Boolean)

  if (!identifiers.length) {
    return
  }

  const payload = {
    item,
    updatedAt: Date.now(),
  }

  for (const identifier of identifiers) {
    for (const cacheKey of getProjectionCacheKeys(spaceName, identifier)) {
      localStorage.setItem(cacheKey, JSON.stringify(payload))
    }
  }
}

function readProjectionCache(spaceName = '', identifier = '') {
  if (typeof window === 'undefined') {
    return null
  }

  for (const cacheKey of getProjectionCacheKeys(spaceName, identifier)) {
    try {
      const raw = localStorage.getItem(cacheKey)
      if (!raw) {
        continue
      }

      const parsed = JSON.parse(raw)
      if (parsed?.item) {
        return parsed.item
      }
    }
    catch {
      // ignore malformed cache and continue
    }
  }

  return null
}

function removeProjectionCache(spaceName = '', identifier = '') {
  if (typeof window === 'undefined') {
    return
  }

  const cachedItem = typeof identifier === 'string'
    ? readProjectionCache(spaceName, identifier)
    : null
  const identifiers = [
    typeof identifier === 'string' ? identifier : '',
    typeof identifier === 'object' ? identifier?.id : '',
    typeof identifier === 'object' ? identifier?.projectionSlug : '',
    cachedItem?.id,
    cachedItem?.projectionSlug,
  ]
    .map(value => normalizeProjectionIdentifier(value))
    .filter(Boolean)

  const deduped = [...new Set(identifiers)]
  for (const id of deduped) {
    for (const cacheKey of getProjectionCacheKeys(spaceName, id)) {
      localStorage.removeItem(cacheKey)
      localStorage.removeItem(`${cacheKey}:id`)
    }
  }
}

function buildProjectionCacheItem({
  spaceName,
  item,
  title = '',
  description = '',
  schematic = null,
  previewModel = null,
  placement = null,
  visibility = 'public',
  thumbnailDataUrl = '',
  fileName = '',
  mimeType = '',
  fileSize = 0,
}) {
  const safeItem = item && typeof item === 'object' ? item : {}
  const kind = safeItem.kind === 'replaymod' || /\.mcpr$/iu.test(String(fileName || safeItem.fileName || ''))
    ? 'replaymod'
    : 'schematic'
  return {
    ...safeItem,
    kind,
    id: String(safeItem.id || '').trim(),
    projectionSlug: String(safeItem.projectionSlug || '').trim(),
    space: String(spaceName || safeItem.space || '').trim(),
    title: String(safeItem.title || title || schematic?.name || fileName || 'World').trim(),
    description: String(safeItem.description || description || '').trim(),
    visibility: normalizeProjectionVisibility(safeItem.visibility || visibility),
    schematic: kind === 'replaymod' ? null : safeItem.schematic || schematic || null,
    placement: kind === 'replaymod' ? null : safeItem.placement || placement || null,
    preview: kind === 'replaymod'
      ? null
      : buildProjectionPreview({
          item: safeItem,
          preview: safeItem.preview,
          previewModel,
          schematic,
        }),
    thumbnailDataUrl: String(safeItem.thumbnailDataUrl || thumbnailDataUrl || '').trim(),
    thumbnailSky: normalizeThumbnailSky(safeItem.thumbnailSky),
    previewModel: kind === 'replaymod' ? null : safeItem.previewModel || previewModel || null,
    sourceFile: {
      fileName: String(fileName || safeItem.fileName || 'uploaded.schematic').trim(),
      mimeType: String(mimeType || safeItem.mimeType || 'application/octet-stream').trim(),
      size: Math.max(0, Math.round(Number(safeItem?.sourceFile?.size ?? fileSize ?? 0) || 0)),
    },
  }
}

function normalizeProjectionNameCandidate(projectionName = '', title = '', schematic = null, file = null) {
  const displayName = ensureProjectionDisplayName(
    projectionName || title || schematic?.name || file?.name || '',
    'World',
  )
  return normalizeProjectionSlug(displayName)
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, options)
  const contentType = String(response.headers.get('Content-Type') || '').toLowerCase()
  const rawText = await response.text()
  let payload = null
  if (rawText) {
    try {
      payload = JSON.parse(rawText)
    }
    catch {
      payload = null
    }
  }

  if (!response.ok) {
    throw new Error(payload?.details || payload?.error || 'request_failed')
  }

  if (!contentType.includes('application/json')) {
    throw new Error('当前本地 dev 没有跑起 /api Functions，请使用带 Pages Functions 的服务端环境')
  }

  if (!payload || typeof payload !== 'object') {
    throw new Error('API 返回了空响应，当前环境无法读取投影数据')
  }

  return payload
}

async function requestBinary(url, options = {}) {
  const response = await fetch(url, options)
  if (!response.ok) {
    const rawText = await response.text().catch(() => '')
    let payload = null
    if (rawText) {
      try {
        payload = JSON.parse(rawText)
      }
      catch {
        // Non-JSON error body (e.g. an HTML 404 page): surface the raw text.
        throw new Error(rawText)
      }
    }
    throw new Error(payload?.details || payload?.error || 'request_failed')
  }

  return {
    buffer: await response.arrayBuffer(),
    mimeType: String(response.headers.get('Content-Type') || 'application/octet-stream').trim(),
    size: Math.max(0, Math.round(Number(response.headers.get('Content-Length') || 0) || 0)),
  }
}

export async function fetchGallery(spaceName, session = null, { signal } = {}) {
  return requestJson(buildApiUrl('/api/gallery', { space: spaceName }), {
    signal,
    headers: buildHeaders(session),
  })
}

export async function fetchDiscoverProjectionFeed(limit = 12) {
  const normalizedLimit = Math.min(24, Math.max(1, Math.round(Number(limit) || 12)))
  return requestJson(buildApiUrl('/api/discover', { limit: normalizedLimit }), {
    headers: buildHeaders(),
  })
}

export async function checkSpaceNameAvailability(spaceName, session = null) {
  const normalizedSpaceName = String(spaceName || '').trim().toLowerCase()
  if (!normalizedSpaceName)
    return { available: false, reason: 'invalid_space_name' }
  const gallery = await fetchGallery(normalizedSpaceName, session)
  const items = Array.isArray(gallery?.items) ? gallery.items : []
  if (gallery?.profile || gallery?.spaceExists || items.length > 0) {
    return { available: false, reason: gallery?.profile ? 'already_claimed' : 'legacy_space_exists' }
  }
  const response = await fetch(`/spaces/${encodeURIComponent(normalizedSpaceName)}/world-config.json`, {
    method: 'GET',
    cache: 'no-store',
  })
  if (!response.ok && response.status !== 404)
    throw new Error('space_availability_check_failed')
  if (response.ok && String(response.headers.get('content-type') || '').toLowerCase().includes('application/json')) {
    return { available: false, reason: 'static_space_exists' }
  }
  return { available: true, reason: '' }
}

export async function claimGallerySpace(options = {}) {
  const {
    spaceName,
    displayName = '',
    bio = '',
    title,
    session = null,
  } = options

  const payload = await requestJson('/api/gallery/claim', {
    method: 'POST',
    headers: buildHeaders(session, {
      'Content-Type': 'application/json',
    }),
    body: JSON.stringify({
      space: spaceName,
      displayName,
      bio,
      title,
    }),
  })

  emitGalleryChanged({
    type: 'claim',
    spaceName,
  })

  return payload
}

export async function checkProjectionNameAvailability(spaceName, projectionName, session = null) {
  const candidateSlug = normalizeProjectionNameCandidate(projectionName)
  if (!candidateSlug)
    return { available: false, reason: 'invalid_projection_name' }
  const payload = await fetchGallery(spaceName, session)
  const items = Array.isArray(payload?.items) ? payload.items : []
  const duplicate = items.some(item => normalizeProjectionNameCandidate(item?.projectionSlug || item?.title || '') === candidateSlug)
  return { available: !duplicate, reason: duplicate ? 'projection_name_exists' : '' }
}

export async function createGalleryItem({
  spaceName,
  title = '',
  description = '',
  file,
  schematic,
  previewModel,
  replay = null,
  placement = null,
  redstoneSwitch = null,
  visibility = 'public',
  thumbnailDataUrl = '',
  projectionName = '',
  thumbnailSky = '',
  session = null,
}) {
  const projectionSlug = normalizeProjectionNameCandidate(projectionName, title, schematic, file)
  if (!projectionSlug) {
    throw new Error('invalid_projection_name')
  }

  const payload = shouldUseMockGalleryApi()
    ? await (async () => {
      const fileBuffer = await file.arrayBuffer()
      return requestJson('/api/gallery/items', {
        method: 'POST',
        headers: buildHeaders(session, {
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({
          space: String(spaceName || '').trim(),
          title: String(title || '').trim(),
          description: String(description || '').trim(),
          projectionName: String(projectionName || '').trim(),
          visibility: String(visibility || 'public').trim(),
          replay: replay || null,
          schematic: schematic || null,
          previewModel: previewModel || null,
          placement: placement || null,
          redstoneSwitch: redstoneSwitch || null,
          thumbnailDataUrl: String(thumbnailDataUrl || '').trim(),
          thumbnailSky: normalizeThumbnailSky(thumbnailSky),
          fileName: file?.name || 'uploaded.schematic',
          mimeType: file?.type || 'application/octet-stream',
          fileSize: Number(file?.size || fileBuffer.byteLength || 0),
          fileBase64: arrayBufferToBase64(fileBuffer),
        }),
      })
    })()
    : await (async () => {
      const formData = new FormData()
      formData.set('space', String(spaceName || '').trim())
      formData.set('title', String(title || '').trim())
      formData.set('description', String(description || '').trim())
      formData.set('projectionName', String(projectionName || '').trim())
      formData.set('visibility', String(visibility || 'public').trim())
      formData.set('replay', JSON.stringify(replay || null))
      formData.set('schematic', JSON.stringify(schematic || null))
      formData.set('previewModel', JSON.stringify(previewModel || null))
      formData.set('placement', JSON.stringify(placement || null))
      formData.set('redstoneSwitch', JSON.stringify(redstoneSwitch || null))
      formData.set('thumbnailDataUrl', String(thumbnailDataUrl || '').trim())
      formData.set('thumbnailSky', normalizeThumbnailSky(thumbnailSky))
      formData.set('file', file, file?.name || 'uploaded.schematic')

      return requestJson('/api/gallery/items', {
        method: 'POST',
        headers: buildHeaders(session),
        body: formData,
      })
    })()

  const { clearProjectionWorldCache } = await import('../world/projection-cache.js')
  await clearProjectionWorldCache(spaceName, [projectionSlug, payload?.item?.id])
  saveProjectionCache(spaceName, buildProjectionCacheItem({
    spaceName,
    item: payload?.item || null,
    title,
    description,
    schematic,
    previewModel,
    placement,
    visibility,
    thumbnailDataUrl,
    fileName: file?.name || 'uploaded.schematic',
    mimeType: file?.type || 'application/octet-stream',
    fileSize: Number(file?.size || 0),
  }))

  emitGalleryChanged({
    type: 'create',
    spaceName,
    item: payload?.item || null,
  })

  return payload
}

export async function fetchGalleryItem(spaceName, itemId, session = null) {
  const payload = await requestJson(buildApiUrl('/api/gallery/item', {
    space: spaceName,
    item: itemId,
  }), {
    headers: buildHeaders(session),
  })
  const cached = readProjectionCache(spaceName, itemId)
  const identityKey = `${getProjectionCacheKeys(spaceName, itemId)[0]}:id`
  const previousItemId = localStorage.getItem(identityKey) || cached?.id
  if (previousItemId && payload.item?.id && previousItemId !== payload.item.id) {
    const { clearProjectionWorldCache } = await import('../world/projection-cache.js')
    await clearProjectionWorldCache(spaceName, [itemId, previousItemId, cached?.projectionSlug, payload.item.projectionSlug])
  }
  if (payload.item?.id)
    localStorage.setItem(identityKey, payload.item.id)
  return payload
}

export async function fetchGalleryItemSource(spaceName, itemId, session = null, sourceFile = null) {
  const fallbackFile = sourceFile && typeof sourceFile === 'object' ? sourceFile : {}

  const payload = await requestBinary(buildApiUrl('/api/gallery/source', {
    space: spaceName,
    item: itemId,
  }), {
    headers: buildHeaders(session),
  })

  return {
    buffer: payload.buffer,
    fileName: String(fallbackFile.fileName || 'uploaded.schematic').trim(),
    mimeType: String(fallbackFile.mimeType || payload.mimeType || 'application/octet-stream').trim(),
    size: Math.max(0, Math.round(Number(fallbackFile.size || payload.size || payload.buffer.byteLength || 0))),
  }
}

export async function deleteGalleryItem(spaceName, identifier, session = null) {
  const { itemId, item } = normalizeProjectionItemIdentifier(identifier)
  const cachedItem = item || readProjectionCache(spaceName, itemId)
  const payload = await requestJson(buildApiUrl('/api/gallery/item', {
    space: spaceName,
    item: itemId,
  }), {
    method: 'DELETE',
    headers: buildHeaders(session),
  })

  const { clearProjectionWorldCache } = await import('../world/projection-cache.js')
  await clearProjectionWorldCache(spaceName, payload.deletedProjectionIds)
  emitGalleryChanged({
    type: 'delete',
    spaceName,
    itemId,
  })

  removeProjectionCache(spaceName, cachedItem || itemId)

  return payload
}
