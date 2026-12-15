import { resolvePublicAssetUrl } from '../utils/public-asset-url.js'
import { AnimationClips } from '../world/player/animation-config.js'

export const SKIN_LIST = ['panda', 'polar', 'sakura', 'frog'].map(id => ({
  id,
  nameKey: `skin.${id}`,
  color: { panda: '#b47c5a', polar: '#8ea5a8', sakura: '#ad8589', frog: '#899470' }[id],
  thumbnail: resolvePublicAssetUrl(`textures/skins/${id}-face.png`),
}))

export const DEFAULT_SKIN_ID = SKIN_LIST[0].id

export const ANIMATION_BUTTONS = [
  { id: 'idle', clip: AnimationClips.IDLE },
  { id: 'walk', clip: AnimationClips.WALK_FORWARD },
  { id: 'run', clip: AnimationClips.RUN_FORWARD },
  { id: 'tpose', clip: AnimationClips.TPOSE },
  { id: 'mine', clip: AnimationClips.MINE },
  { id: 'jump', clip: AnimationClips.JUMP },
]
