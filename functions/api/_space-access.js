import {
  getKv,
  getProjectionId,
  getSpaceName,
  readSpaceJson,
  sendError,
} from './_space.js'
import { readAccountSession } from './auth/_shared.js'
import { findBuiltinEntry, loadBuiltinReadState } from './gallery/_builtin.js'
import { canManageGallery, loadGalleryItemByIdentifier } from './gallery/_shared.js'

function galleryProfileKey(spaceName = '') {
  return `gallery:space:${spaceName}:profile`
}

export async function requireSpaceWriteAccess(context) {
  const spaceName = getSpaceName(context.request)
  if (!spaceName) {
    return {
      account: null,
      kv: null,
      profile: null,
      projectionId: '',
      response: sendError(400, 'invalid_space_name', 'A valid space is required for world writes'),
      spaceName: '',
    }
  }

  const projectionId = getProjectionId(context.request)
  if (projectionId === null) {
    return { response: sendError(400, 'invalid_projection_id') }
  }

  const kv = getKv(context.env)
  if (!kv) {
    return {
      account: null,
      kv: null,
      profile: null,
      projectionId: '',
      response: sendError(500, 'missing_kv_binding', 'Please bind LITEMORA_SPACE_KV in Cloudflare Pages settings'),
      spaceName,
    }
  }

  const account = await readAccountSession(context.request, context.env)
  if (!account) {
    return {
      account: null,
      kv,
      profile: null,
      projectionId: '',
      response: sendError(401, 'authentication_required', 'Please sign in before modifying world data'),
      spaceName,
    }
  }

  const profile = await readSpaceJson(kv, galleryProfileKey(spaceName), null)
  if (!profile?.ownerAccountId || profile.ownerAccountId !== account.id) {
    return {
      account,
      kv,
      profile,
      projectionId: '',
      response: sendError(403, 'world_write_forbidden', 'Only the space owner can modify world data'),
      spaceName,
    }
  }

  return {
    account,
    kv,
    profile,
    projectionId,
    response: null,
    spaceName,
  }
}

// Every world-data endpoint uses the same gallery visibility rules, including
// ID/slug aliases and manifest-only legacy records.
export async function requireWorldReadAccess(context) {
  const spaceName = getSpaceName(context.request)
  const projectionId = getProjectionId(context.request)
  const kv = getKv(context.env)
  const access = { spaceName, projectionId, kv, entry: null, item: null, response: null }
  if (projectionId === null) {
    return { ...access, response: sendError(400, 'invalid_projection_id') }
  }
  if (!projectionId) {
    return access
  }

  const state = await loadBuiltinReadState(context)
  if (state.response) {
    return { ...access, response: state.response }
  }
  const stored = await loadGalleryItemByIdentifier(kv, spaceName, state.manifest, projectionId)
  const item = stored.item || stored.summary
  if (item?.visibility === 'private') {
    const account = await readAccountSession(context.request, context.env)
    if (!canManageGallery(account, state.profile)) {
      return { ...access, response: sendError(404, 'gallery_item_not_found') }
    }
  }
  const entry = item ? null : await findBuiltinEntry(context, state, projectionId)
  if (!item && !entry) {
    return { ...access, response: sendError(404, 'gallery_item_not_found') }
  }
  return { ...access, item: item || entry.item, entry }
}
