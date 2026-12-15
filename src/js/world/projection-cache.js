import { buildSpaceScopedKey } from '../utils/space-context.js'
import { clearAdminWorldConfig } from './backend-world-config.js'
import { removeStoredTerrain } from './terrain/terrain-persistence.js'
import { removeLocalWorldState, WORLD_STATE_STORAGE_KEY } from './world-state-persistence.js'

export async function clearProjectionWorldCache(spaceName, projectionIds) {
  for (const projectionId of new Set(projectionIds.filter(Boolean))) {
    clearAdminWorldConfig('', { spaceName, projectionId })
    await Promise.all([
      removeLocalWorldState(buildSpaceScopedKey(WORLD_STATE_STORAGE_KEY, spaceName, projectionId)),
      removeStoredTerrain(buildSpaceScopedKey('terrain-persistence', spaceName, projectionId)),
    ])
  }
}
