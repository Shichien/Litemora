import { NearestFilter, NearestMipmapNearestFilter, SRGBColorSpace } from 'three'

// 内层和外层共用一张像素图，UV 原点沿用 glTF 的左上角。
export function applySkin(model, texture) {
  texture.flipY = false
  texture.colorSpace = SRGBColorSpace
  texture.magFilter = NearestFilter
  texture.minFilter = NearestMipmapNearestFilter
  model.traverse((child) => {
    if (child.isMesh)
      child.material.map = texture
  })
}
