<script setup>
import { thumbnailSkyImage } from '@three/gallery/thumbnail-skies.js'
import { resolvePublicAssetUrl } from '@three/utils/public-asset-url.js'
import IsoScene from '@ui-components/redstone/IsoScene.vue'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { placeholderBuildScene } from './portal-scenes.js'

const props = defineProps({ works: { type: Array, required: true }, powered: Boolean })
const { t } = useI18n()
const lit = ref(true)
const formats = [
  ['.litematic', 'Litematica'],
  ['.schem', 'Sponge'],
  ['.schematic', 'MCEdit'],
  ['.bp', 'Axiom'],
]
const selected = ref(0)
const current = ref(0)
const work = computed(() => props.works.length ? props.works[current.value % props.works.length] : null)
const sprite = name => resolvePublicAssetUrl(`homepage/${name}.png`)
</script>

<template>
  <div class="features-grid" :class="{ powered }">
    <button type="button" class="feature-card feature-lamp" :aria-pressed="lit" :aria-label="t('home.showcase.lamp')" @click="lit = !lit">
      <span class="card-title">{{ t('home.showcase.lamp') }}</span>
      <span class="lamp-state">
        {{ t(lit ? 'home.showcase.lit' : 'home.showcase.unlit') }}
        <span class="switch" />
      </span>
      <span class="lamp-model">
        <img v-for="suffix in ['', '-on']" :key="suffix" :src="sprite(`lamp-display${suffix}`)" width="960" height="600" draggable="false" loading="lazy" alt="">
      </span>
    </button>
    <div class="feature-card formats">
      <h2 class="card-title">
        {{ t('home.showcase.fileTypes') }}
      </h2>
      <div class="format-name" aria-live="polite">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M6 2h8l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM13 2v6h6M8 13h7m-7 4h5" /></svg>
        {{ formats[selected][1] }}
      </div>
      <div class="format-chips" role="group" :aria-label="t('home.showcase.formats')">
        <button v-for="([extension], index) in formats" :key="extension" type="button" :aria-pressed="selected === index" @click="selected = index">
          {{ extension }}
        </button>
      </div>
    </div>
    <div class="feature-card visit" :style="{ backgroundImage: thumbnailSkyImage(work?.thumbnailSky || 'dawn') }">
      <a class="feature-visit" :href="work?.url || '#discover'" :aria-label="work ? `${t('home.showcase.walk')} · ${work.title}` : t('home.discover.title')">
        <span class="visit-art">
          <img v-if="work?.imageUrl" :key="work.url" :src="work.imageUrl" loading="lazy" alt="">
          <IsoScene v-else :blocks="placeholderBuildScene(work?.variant)" :unit="32" :powered="powered" />
        </span>
        <span class="card-title">
          {{ t(work ? 'home.showcase.walk' : 'home.discover.title') }}
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 19 19 5M6 5h13v13" /></svg>
        </span>
        <span v-if="work" class="work-name" :title="work.title" aria-live="polite">{{ work.title }}</span>
      </a>
      <button v-if="works.length > 1" class="next-work frost" type="button" :aria-label="t('home.showcase.nextWork')" :title="t('home.showcase.nextWork')" @click="current++">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h2c6 0 7 12 13 12h3m-3-3 3 3-3 3M3 18h2c2.3 0 3.6-1.7 5-3.6m4-5c1.5-2 2.7-3.4 4-3.4h3m-3-3 3 3-3 3" /></svg>
      </button>
    </div>
    <span v-for="i in 2" :key="i" class="feature-link" aria-hidden="true">
      <img :src="sprite(`redstone-repeater${powered ? '-on' : ''}`)" alt="" draggable="false">
    </span>
  </div>
</template>

<style scoped>
.features-grid {
  --pad: clamp(24px, 2.65vw, 40px);
  display: grid;
  grid-template-columns: minmax(0, 1.16fr) 68px minmax(0, 1fr);
  grid-template-rows: minmax(194px, auto) minmax(218px, auto);
  row-gap: var(--show-gap);
}
.feature-card {
  position: relative;
  overflow: hidden;
  border-radius: var(--show-radius);
  box-shadow: inset 0 0 0 1px #ffffff13;
  color: #fff;
  text-align: left;
  isolation: isolate;
}
.card-title { display: flex; gap: 10px; align-items: center; font-size: clamp(24px, 2.15vw, 32px); font-weight: 650; letter-spacing: -.035em; line-height: 1.2; }
.feature-lamp {
  grid-area: 1 / 1 / 3 / 2;
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: center;
  padding: var(--pad) var(--pad) 0;
  background: linear-gradient(140deg, #252327, #161619);
}
.feature-lamp::before, .feature-lamp::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: -1;
}
.feature-lamp::before {
  background: radial-gradient(ellipse at 69% 44%, #efa13e9e, transparent 50%), linear-gradient(140deg, #241c1d, #522d1f 62%, #281914);
  opacity: 0;
  transition: opacity .36s;
}
.feature-lamp[aria-pressed=true]::before { opacity: 1; }
.feature-lamp::after {
  background: repeating-linear-gradient(18deg, transparent 0 18px, #ffdeb413 18px 19px), repeating-linear-gradient(-37deg, transparent 0 28px, #ffdeb413 28px 29px);
  mask-image: linear-gradient(transparent 19%, black 78%);
}
.lamp-state { display: flex; align-items: center; gap: 12px; font-size: 14px; font-weight: 500; color: #fffd; }
.switch { width: 51px; height: 30px; padding: 3px; border-radius: 99px; background: #ffffff35; transition: background .2s; }
.switch::after { display: block; content: ''; width: 24px; height: 24px; border-radius: 50%; background: white; box-shadow: 0 1px 5px #0003; transition: transform .36s var(--show-spring); }
[aria-pressed=true] .switch { background: #ff7141; }
[aria-pressed=true] .switch::after { transform: translateX(21px); }
.lamp-model { position: relative; grid-column: 1 / -1; display: block; width: calc(100% + 2 * var(--pad)); margin-inline: calc(-1 * var(--pad)); aspect-ratio: 1.6; filter: drop-shadow(0 18px 16px #1208026b); transition: transform .4s var(--show-spring); }
.lamp-model img { position: absolute; inset: 0; width: 100%; height: 100%; image-rendering: auto; transition: opacity .18s; }
[aria-pressed=false] .lamp-model img:last-child, [aria-pressed=true] .lamp-model img:first-child { opacity: 0; }
.feature-link { grid-column: 2; grid-row: 1; align-self: center; display: grid; place-items: center; height: 28px; background: var(--dust-across) center / 32px 28px repeat-x; }
.feature-link:last-child { grid-row: 2; }
.powered .feature-link { background-image: var(--dust-across-on); }
.feature-link img { width: 58px; max-width: none; margin-block: -15px; filter: drop-shadow(0 4px 3px #0009); image-rendering: auto; }
.formats { grid-area: 1 / 3; display: grid; grid-template-columns: auto 1fr; gap: 22px 10px; padding: var(--pad); align-content: space-between; background: linear-gradient(125deg,#272934,#1a1c23); }
.format-name { display: flex; align-items: center; justify-content: flex-end; gap: 7px; font-size: 15px; color: #c2cbdf; }
.format-chips { display: flex; align-items: center; grid-column: 1 / -1; padding: 4px; gap: 2px; background: #0003; border-radius: 14px; }
.format-chips button { flex: auto; min-height: 44px; padding-inline: 5px; border-radius: 11px; color: #c0c2cd; font: 500 clamp(12px, 1.02vw, 15px)/1 var(--rs-font-mono); transition: color .2s, background .2s; }
.format-chips button[aria-pressed=true] { background: #fff; color: #15161a; box-shadow: 0 2px 6px #0003; }
.visit { grid-area: 2 / 3; display: grid; background-size: cover; background-position: center; }
.feature-visit { position: relative; display: flex; flex-direction: column; align-items: flex-start; justify-content: space-between; padding: var(--pad); gap: 72px; background: linear-gradient(90deg,#101318e6, #10131977 46%, transparent); }
.visit-art { position: absolute; inset: 10% 0 4% 40%; display: grid; place-items: center; pointer-events: none; transition: transform .45s var(--show-spring); }
.visit-art img { position: absolute; width: 100%; height: 100%; object-fit: contain; image-rendering: auto; filter: drop-shadow(0 12px 14px #0003); }
.visit .card-title { position: relative; max-width: calc(100% - 36px); }
.work-name { position: relative; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; max-width: 55%; font-size: 16px; line-height: 1.4; color: #fff; overflow-wrap: anywhere; text-shadow: 0 1px 4px #0007; }
.next-work { position: absolute; top: 16px; right: 16px; display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; color: white; }
.feature-visit:focus-visible { outline-offset: -4px !important; border-radius: inherit; }
@media (hover:hover) {
  .feature-lamp:hover .lamp-model { transform: translateY(-4px) scale(1.025); }
  .feature-visit:hover .visit-art { transform: translateX(-4px) scale(1.04); }
  .format-chips button:hover:not([aria-pressed=true]) { color: white; background: #ffffff10; }
}
@media (max-width: 1130px) {
  .features-grid { --pad: 24px; grid-template-columns: minmax(0, 1fr) 56px minmax(340px, 1fr); grid-template-rows: minmax(164px, auto) minmax(190px,auto); }
  .format-chips button { font-size: 12px; }
}
@media (max-width: 940px) {
  .features-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--show-gap); grid-template-rows: auto auto; }
  .feature-lamp { grid-area: 1 / 1 / 2 / 3; }
  .lamp-model { width: min(calc(100% + 2 * var(--pad)), 490px); justify-self: center; }
  .formats { grid-area: 2 / 1; grid-template-columns: 1fr; align-content: start; gap: 16px; }
  .format-name { justify-content: flex-start; grid-row: 3; min-height: 30px; }
  .format-chips { display: grid; grid-template-columns: 1fr 1fr; }
  .feature-link { display: none; }
  .visit { grid-area: 2 / 2; }
  .visit-art { position: relative; inset: auto; grid-row: 2; width: 100%; height: 130px; align-self: center; }
  .visit-art :deep(.iso-scene) { position: absolute; transform: scale(.78); }
  .visit-art img { transform: scale(1.1); }
  .next-work { top: 12px; right: 12px; }
  .work-name { max-width: 100%; }
  .feature-visit {
    display: grid;
    grid-template-rows: auto 1fr auto;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
    background: linear-gradient(130deg,#101318b0,transparent 85%), linear-gradient(0deg,#101318b0,transparent 42%);
  }
}
@media (max-width: 720px) {
  .features-grid { --pad: clamp(18px, 5.25vw, 26px); grid-template-columns: minmax(0, 1fr); }
  .features-grid > .feature-card { grid-area: auto; }
  .feature-lamp { padding-bottom: 12px; row-gap: 8px; }
  .lamp-state { font-size: 12px; gap: 7px; }
  .formats { grid-template-columns: 1fr auto; align-items: center; }
  .format-name { grid-row: auto; font-size: 13px; }
  .card-title { font-size: 22px; }
  .next-work { top: 10px; right: 12px; }
  .visit-art { height: clamp(120px, 34vw, 174px); }
  .work-name { font-size: 14px; }
}
@media (max-width: 375px) {
  .format-name svg { display: none; }
  .card-title { font-size: 20px; }
  .lamp-state { gap: 5px; }
  .formats:lang(en) .card-title { font-size: 17px; }
  .feature-lamp:lang(en) .card-title { font-size: 18px; }
}
</style>
