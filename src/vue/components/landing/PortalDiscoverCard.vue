<script setup>
// Discover feed card: real thumbnail when one exists, otherwise a small iso build
// that powers on while the card is hovered or focused.
import { thumbnailSkyImage } from '@three/gallery/thumbnail-skies.js'
import IsoScene from '@ui-components/redstone/IsoScene.vue'
import { computed, ref, watch } from 'vue'
import { placeholderBuildScene } from './portal-scenes.js'

const props = defineProps({
  space: { type: Object, required: true },
  sky: { type: String, required: true },
})

const active = ref(false)
const failedUrl = ref('')
watch(() => props.space.imageUrl, () => {
  failedUrl.value = ''
})

const showImage = computed(() => !!props.space.imageUrl && failedUrl.value !== props.space.imageUrl)
const blocks = computed(() => placeholderBuildScene(props.space.variant))

function onImageError() {
  failedUrl.value = props.space.imageUrl
}
</script>

<template>
  <a
    :href="space.url"
    class="discover-card"
    :class="{ 'is-active': active }"
    @mouseenter="active = true"
    @mouseleave="active = false"
    @focus="active = true"
    @blur="active = false"
  >
    <div class="discover-art" :style="{ backgroundImage: thumbnailSkyImage(sky) }">
      <img
        v-if="showImage"
        class="discover-art__img"
        :src="space.imageUrl"
        alt=""
        loading="lazy"
        decoding="async"
        @error="onImageError"
      >
      <div v-else class="discover-art__build">
        <IsoScene :blocks="blocks" :unit="40" :powered="active" />
      </div>
    </div>
    <div class="discover-info">
      <div class="author-info">
        <h3 :title="space.title">{{ space.title }}</h3>
        <div class="credit">
          <img v-if="space.ownerAvatar" :src="space.ownerAvatar" alt="" loading="lazy">
          <span>{{ space.author }}</span>
          <span v-if="space.author !== space.spaceLabel" class="space-name">/{{ space.spaceLabel }}</span>
        </div>
      </div>
      <svg class="enter" viewBox="0 0 24 24" width="19" height="19" stroke-width="1.8" stroke="currentColor" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 19 19 5M6 5h13v13" /></svg>
    </div>
  </a>
</template>

<style scoped>
.discover-card { display: block; min-width: 0; text-decoration: none; border-radius: 18px; }
.discover-art {
  display: grid;
  place-items: center;
  position: relative;
  aspect-ratio: 16 / 10;
  border-radius: 18px;
  overflow: hidden;
  background: var(--rs-bg-2) center / cover no-repeat;
  image-rendering: auto;
  transition: transform .34s var(--show-spring);
}
.discover-art::after { content: ''; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset 0 0 0 1px #ffffff18; }
.discover-art__img, .discover-art__build { position: absolute; width: 100%; height: 100%; object-fit: contain; display: grid; place-items: center; transition: transform .5s var(--show-spring); }
.discover-info { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 15px 4px 0; }
.author-info { min-width: 0; }
h3 { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; color: var(--rs-text); font-size: clamp(17px, 1.35vw, 20px); line-height: 1.32; font-weight: 620; letter-spacing: -.02em; overflow-wrap: anywhere; }
.credit { display: flex; align-items: center; gap: 8px; margin-top: 6px; line-height: 1.45; font-size: 13px; color: var(--rs-text-2); }
.credit img { width: 20px; height: 20px; border-radius: 50%; }
.credit span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.space-name { color: #93959f; }
.enter { flex: none; color: #afafb5; margin-top: 3px; transition: transform .3s var(--show-spring), color .3s; }
.discover-card.is-active .enter { transform: translate(2px, -2px); color: white; }
.discover-card.is-active .discover-art { transform: translateY(-3px); }
.discover-card.is-active :is(.discover-art__img, .discover-art__build) { transform: scale(1.05); }
@media (max-width: 720px) {
  .discover-info { padding-top: 12px; }
  .credit { margin-top: 4px; }
}
</style>
