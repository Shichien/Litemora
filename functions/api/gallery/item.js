import { getScopedKey } from '../_space.js'
import { readAccountSession } from '../auth/_shared.js'
import { findBuiltinEntry, loadBuiltinReadState } from './_builtin.js'
import { getGalleryProjectionIds } from './_gallery-slugs.js'
import {
  canManageGallery,
  deleteGalleryKey,
  galleryDiscoverKey,
  galleryItemKey,
  galleryManifestKey,
  galleryProfileKey,
  gallerySourceKey,
  loadGalleryItemByIdentifier,
  loadGalleryState,
  normalizeSourceFileMetadata,
  publicGalleryItems,
  readGalleryJson,
  removeDiscoverProjectionEntry,
  sendError,
  sendJson,
  writeGalleryJson,
} from './_shared.js'

function getRequestedItemId(request) {
  try {
    const url = new URL(request.url)
    return String(url.searchParams.get('item') || '').trim()
  }
  catch {
    return ''
  }
}

export async function onRequestGet(context) {
  try {
    const state = await loadBuiltinReadState(context)
    if (state.response) {
      return state.response
    }

    const itemId = getRequestedItemId(context.request)
    if (!itemId) {
      return sendError(400, 'missing_item_id', 'A gallery item id is required')
    }

    const stored = await loadGalleryItemByIdentifier(state.kv, state.spaceName, state.manifest, itemId)
    const builtin = stored.item ? null : await findBuiltinEntry(context, state, itemId)
    const item = stored.item || builtin?.item
    if (!item) {
      return sendError(404, 'gallery_item_not_found')
    }

    const viewer = await readAccountSession(context.request, context.env)
    const canManage = !builtin && canManageGallery(viewer, state.profile)
    if (item.visibility === 'private' && !canManage) {
      return sendError(404, 'gallery_item_not_found')
    }

    return sendJson(200, {
      item: {
        ...item,
        sourceFile: item.visibility === 'public' || canManage
          ? normalizeSourceFileMetadata(item?.sourceFile || {})
          : undefined,
      },
      viewer: {
        authenticated: !!viewer,
        account: viewer,
        canManage,
      },
    })
  }
  catch (error) {
    return sendError(500, 'gallery_item_read_failed', error?.message || 'unknown_error')
  }
}

export async function onRequestDelete(context) {
  try {
    const state = await loadGalleryState(context)
    if (state.response) {
      return state.response
    }

    const viewer = await readAccountSession(context.request, context.env)
    if (!canManageGallery(viewer, state.profile)) {
      return sendError(403, 'gallery_delete_forbidden', 'Only the gallery owner can delete builds')
    }

    const itemId = getRequestedItemId(context.request)
    if (!itemId) {
      return sendError(400, 'missing_item_id', 'A gallery item id is required')
    }

    const { item, itemId: resolvedItemId, summary } = await loadGalleryItemByIdentifier(
      state.kv,
      state.spaceName,
      state.manifest,
      itemId,
    )
    if (!item || !resolvedItemId) {
      return sendError(404, 'gallery_item_not_found')
    }

    const manifest = state.manifest || {
      items: [],
    }
    const nextItems = publicGalleryItems({
      items: manifest.items.filter(entry => entry?.id !== resolvedItemId),
    }, state.profile, viewer)

    const nextManifest = {
      ...manifest,
      updatedAt: Date.now(),
      items: manifest.items.filter(entry => entry?.id !== resolvedItemId),
    }
    const nextProfile = state.profile
      ? {
          ...state.profile,
          itemCount: nextManifest.items.length,
          updatedAt: Date.now(),
        }
      : null

    // IDs and readable slugs have both been used as storage scopes. Remove all
    // records in each scope, including sharded world-state chunks.
    const deletedProjectionIds = getGalleryProjectionIds(item, summary)
    for (const projectionId of deletedProjectionIds) {
      const prefix = getScopedKey('', state.spaceName, projectionId)
      let cursor
      let complete = false
      const keys = []
      while (!complete) {
        const page = await state.kv.list({ prefix, cursor, limit: 100 })
        keys.push(...page.keys.map(key => key.name))
        cursor = page.cursor
        complete = page.list_complete
      }
      for (let offset = 0; offset < keys.length; offset += 100) {
        await Promise.all(keys.slice(offset, offset + 100).map(key => state.kv.delete(key)))
      }
    }
    await deleteGalleryKey(state.kv, galleryItemKey(state.spaceName, resolvedItemId))
    await deleteGalleryKey(state.kv, gallerySourceKey(state.spaceName, resolvedItemId))
    await writeGalleryJson(state.kv, galleryManifestKey(state.spaceName), nextManifest)
    if (nextProfile) {
      await writeGalleryJson(state.kv, galleryProfileKey(state.spaceName), nextProfile)
    }
    const discoverEntries = await readGalleryJson(state.kv, galleryDiscoverKey(), [])
    await writeGalleryJson(
      state.kv,
      galleryDiscoverKey(),
      removeDiscoverProjectionEntry(
        removeDiscoverProjectionEntry(discoverEntries, state.spaceName, resolvedItemId),
        state.spaceName,
        item?.projectionSlug || '',
      ),
    )

    return sendJson(200, {
      ok: true,
      items: nextItems,
      profile: nextProfile,
      deletedProjectionIds,
    })
  }
  catch (error) {
    return sendError(500, 'gallery_item_delete_failed', error?.message || 'unknown_error')
  }
}

export function onRequest() {
  return sendError(405, 'method_not_allowed')
}
