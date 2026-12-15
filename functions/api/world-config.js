import { requireSpaceWriteAccess, requireWorldReadAccess } from './_space-access.js'
import {
  DEFAULT_WORLD_CONFIG,
  getScopedKey,
  readSpaceJson,
  sendError,
  sendJson,
  writeSpaceJson,
} from './_space.js'
import { builtinWorldConfig } from './gallery/_builtin.js'

export async function onRequestGet(context) {
  try {
    const access = await requireWorldReadAccess(context)
    if (access.response)
      return access.response
    const { spaceName, projectionId, kv, entry } = access
    const key = getScopedKey('world-config', spaceName, projectionId)
    const storedConfig = await readSpaceJson(kv, key, null)
    const config = storedConfig && typeof storedConfig === 'object'
      ? storedConfig
      : entry ? builtinWorldConfig(entry) : DEFAULT_WORLD_CONFIG
    return sendJson(200, {
      ...config,
      __meta: {
        exists: !!storedConfig || !!entry,
        projection: projectionId || '',
      },
    })
  }
  catch (error) {
    return sendError(500, 'world_config_read_failed', error?.message || 'unknown_error')
  }
}

export async function onRequestPost(context) {
  try {
    const payload = await context.request.json().catch(() => null)
    if (!payload || typeof payload !== 'object') {
      return sendError(400, 'invalid_world_config_payload')
    }

    const access = await requireSpaceWriteAccess(context)
    if (access.response) {
      return access.response
    }

    const { kv, projectionId, spaceName } = access
    const readAccess = await requireWorldReadAccess(context)
    if (readAccess.response)
      return readAccess.response
    if (readAccess.entry)
      return sendError(403, 'builtin_projection_read_only')
    const key = getScopedKey('world-config', spaceName, projectionId)

    await writeSpaceJson(kv, key, payload)
    return sendJson(200, { ok: true })
  }
  catch (error) {
    return sendError(500, 'world_config_write_failed', error?.message || 'unknown_error')
  }
}

export function onRequest() {
  return sendError(405, 'method_not_allowed')
}
