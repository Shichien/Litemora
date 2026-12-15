import { getKv, sendError, sendJson } from './_space.js'
import {
  galleryDiscoverKey,
  readGalleryJson,
} from './gallery/_shared.js'

function parseLimit(request) {
  try {
    const url = new URL(request.url)
    const value = Number(url.searchParams.get('limit') || 12)
    if (!Number.isFinite(value)) {
      return 12
    }
    return Math.min(24, Math.max(1, Math.round(value)))
  }
  catch {
    return 12
  }
}

export async function onRequestGet(context) {
  try {
    const kv = getKv(context.env)
    if (!kv)
      return sendError(503, 'missing_kv_binding')
    const limit = parseLimit(context.request)
    const items = await readGalleryJson(kv, galleryDiscoverKey(), [])
    if (!Array.isArray(items))
      throw new Error('invalid_discover_index')

    return sendJson(200, {
      items: items.slice(0, limit),
    })
  }
  catch (error) {
    return sendError(500, 'discover_read_failed', error?.message || 'unknown_error')
  }
}

export function onRequest() {
  return sendError(405, 'method_not_allowed')
}
