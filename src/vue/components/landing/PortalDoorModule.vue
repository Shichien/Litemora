<script setup>
import { resolvePublicAssetUrl } from '@three/utils/public-asset-url.js'
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps({ open: Boolean })
const emit = defineEmits(['toggle'])
const { t } = useI18n()
const PistonDoorPreview = defineAsyncComponent(() => import('./PistonDoorPreview.vue'))
const powered = computed(() => !props.open)
const lampUrl = computed(() => resolvePublicAssetUrl(`homepage/redstone-lamp${powered.value ? '-on' : ''}.png`))
const level = computed(() => powered.value ? 15 : 0)
const preview = ref(null)
const stage = ref(null)
const expanded = ref(false)
const canExpand = document.fullscreenEnabled
const fullscreenLabel = computed(() => t(expanded.value ? 'home.showcase.exitFullscreen' : 'home.showcase.fullscreen'))

function toggleFullscreen() {
  if (expanded.value)
    return document.exitFullscreen()
  return stage.value.requestFullscreen()
}

function syncFullscreen() {
  expanded.value = document.fullscreenElement === stage.value
}
onMounted(() => document.addEventListener('fullscreenchange', syncFullscreen))
onBeforeUnmount(() => document.removeEventListener('fullscreenchange', syncFullscreen))
</script>

<template>
  <div ref="stage" class="door-module" :class="{ 'is-powered': powered }">
    <span class="door-module__source" data-rail-source aria-hidden="true">
      <img :src="lampUrl" alt="" draggable="false">
    </span>
    <div class="door-module__scene">
      <PistonDoorPreview ref="preview" :open="open" overworld @toggle="emit('toggle')" />
    </div>
    <div class="viewer-tools">
      <div class="door-module__signal frost" :aria-label="t('home.showcase.signalLevel', { level })" role="img">
        <img :src="resolvePublicAssetUrl('minecraft-default-pack/assets/minecraft/textures/item/redstone.png')" width="22" height="22" alt="" draggable="false">
        <span class="meter" aria-hidden="true"><i v-for="i in 15" :key="i" /></span>
        <span class="level">{{ level }}</span>
      </div>
      <div class="view-buttons frost">
        <button type="button" class="reset-view" :title="t('home.showcase.resetView')" :aria-label="t('home.showcase.resetView')" @click="preview?.resetView()">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 10a8.5 8.5 0 1 1 1.3 7M3.5 4.5V10H9" /></svg>
        </button>
        <button v-if="canExpand" class="expand-view" type="button" :title="fullscreenLabel" :aria-label="fullscreenLabel" @click="toggleFullscreen">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path v-if="expanded" d="M9 3v6H3m18 0h-6V3M9 21v-6H3m18 0h-6v6" />
            <path v-else d="M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5" />
          </svg>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.door-module {
  --piston-preview-height: clamp(420px, 44vw, 600px);
  position: relative;
  isolation: isolate;
  border-radius: var(--show-radius);
  box-shadow: 0 22px 64px #0004;
}
.door-module__scene {
  overflow: hidden;
  border-radius: inherit;
  min-height: var(--piston-preview-height);
  background: #14151b;
}
.door-module__scene::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  box-shadow: inset 0 1px 0 #fff4, inset 0 0 0 1px #fff2;
  pointer-events: none;
}
.door-module__source {
  position: absolute;
  z-index: 4;
  top: 50%;
  left: 0;
  display: grid;
  place-items: center;
  grid-template: 100% / 100%;
  width: 46px;
  height: 46px;
  transform: translate(-32%, -50%);
  pointer-events: none;
  filter: drop-shadow(0 6px 8px #000a);
}
.door-module__source img { width: 136%; max-width: none; image-rendering: auto; }
.door-module:fullscreen { --piston-preview-height: 100dvh; border-radius: 0; }
.door-module:fullscreen .door-module__source { visibility: hidden; }
.viewer-tools {
  --glass-tint: #10101485;
  position: absolute;
  inset: auto 24px 22px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  pointer-events: none;
}
.door-module__signal, .view-buttons { display: flex; align-items: center; min-height: 46px; border-radius: 99px; color: white; }
.door-module__signal { gap: 12px; padding: 0 16px; }
.level { font: 600 15px/1 var(--show-font); font-variant-numeric: tabular-nums; min-width: 2ch; text-align: center; }
.meter { display: flex; gap: 3px; }
.meter i { width: 4px; height: 13px; border-radius: 1px; background: #ffffff40; transition: background .22s, box-shadow .22s; }
.is-powered .meter i { background: #ff6a50; box-shadow: 0 0 6px #ff472466; }
.view-buttons { pointer-events: auto; padding-inline: 3px; }
.view-buttons button { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; transition: background .2s; }
.view-buttons button:hover { background: #ffffff24; }
.view-buttons svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
@media (max-width: 720px) {
  .door-module { --piston-preview-height: clamp(355px, 108vw, 480px); }
  .door-module__source { width: 40px; height: 40px; }
  .viewer-tools { inset: auto 12px 12px; }
  .door-module__signal { padding-inline: 11px; gap: 7px; }
  .meter { gap: 2px; }
  .meter i { width: 2px; height: 10px; }
}
@media (max-width: 380px) { .meter { display: none; } }
</style>
