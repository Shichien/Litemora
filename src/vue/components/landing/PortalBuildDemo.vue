<script setup>
import { resolvePublicAssetUrl } from '@three/utils/public-asset-url.js'
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'

const { t, locale } = useI18n()
// Construction checkpoints in alpine-cabin.litematic, from ground level to chimney.
const stages = [[0, 2032], [1, 2182], [4, 2555], [7, 2945], [10, 3205], [14, 3345]]
const last = stages.length - 1
const stage = ref(last)
const playing = ref(false)
const count = computed(() => t('home.showcase.blocks', { count: stages[stage.value][1].toLocaleString(locale.value) }))
let timer

function pause() {
  clearInterval(timer)
  playing.value = false
}

function toggleBuild() {
  if (playing.value) {
    pause()
    return
  }
  if (stage.value === last)
    stage.value = 0
  playing.value = true
  timer = setInterval(() => {
    stage.value++
    if (stage.value === last)
      pause()
  }, 650)
}
onBeforeUnmount(pause)
</script>

<template>
  <div class="build-demo">
    <div class="demo-copy">
      <h2>
        {{ t('home.showcase.headline') }}
        <span>{{ t('home.showcase.highlight') }}</span>
      </h2>
      <a class="frost sample-link" :href="resolvePublicAssetUrl('homepage/cabin/alpine-cabin.litematic')" download>
        <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true">
          <path d="M12 3v12m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
        </svg>
        {{ t('home.showcase.download') }}
      </a>
    </div>
    <div class="model-view">
      <div class="model" role="img" :aria-label="t('home.showcase.cabin')">
        <img
          v-for="([level], i) in stages" :key="level"
          :src="resolvePublicAssetUrl(`homepage/cabin/layer-${level}.webp`)" :class="{ shown: stage === i }"
          width="820" height="820" loading="lazy" draggable="false" alt=""
        >
      </div>
      <div class="frost scrubber">
        <button type="button" :aria-label="t(playing ? 'home.showcase.pause' : 'home.showcase.play')" @click="toggleBuild">
          <svg width="17" height="17" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <path v-if="playing" d="M4 3h4v14H4zm8 0h4v14h-4z" />
            <path v-else d="M4 3.8a1.4 1.4 0 0 1 2.1-1.2l11 6.2a1.4 1.4 0 0 1 0 2.4l-11 6.2A1.4 1.4 0 0 1 4 16.2z" />
          </svg>
        </button>
        <input
          v-model.number="stage" type="range" min="0" :max="last" step="1"
          :aria-label="t('home.showcase.layers')" :aria-valuetext="count" :style="{ '--fill': `${stage / last * 100}%` }"
          @input="pause"
        >
        <output>{{ count }}</output>
      </div>
    </div>
  </div>
</template>

<style scoped>
.build-demo {
  position: relative;
  display: grid;
  grid-template-columns: 1.08fr 1fr;
  align-items: center;
  isolation: isolate;
  padding: 8px 6% 24px;
  background: radial-gradient(ellipse 38% 55% at 69% 50%, #34757259, transparent);
}
.build-demo::before {
  content: '';
  position: absolute;
  inset: 4% 0;
  z-index: -1;
  background: linear-gradient(30deg, transparent 49%, #aff8ec20 50%, transparent 51%) 0 0 / 52px 30px,
              linear-gradient(-30deg, transparent 49%, #aff8ec20 50%, transparent 51%) 0 0 / 52px 30px;
  mask-image: radial-gradient(ellipse 39% 50% at 73% 54%, #000, transparent);
}
h2 {
  font-size: clamp(29px, 3.75vw, 56px);
  letter-spacing: -0.045em;
  font-weight: 650;
  line-height: 1.2;
  text-wrap: balance;
}
h2 span { display: block; color: #a2b7bd; }
.sample-link {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  border-radius: 99px;
  margin-top: 34px;
  min-height: 48px;
  padding: 0 21px;
  color: #f5f5f7;
  font-size: 15px;
  font-weight: 600;
}
.model-view { display: grid; justify-items: center; min-width: 0; }
.model { position: relative; width: min(100%, 420px); aspect-ratio: 1; filter: drop-shadow(0 14px 22px #0006); }
.model img { position: absolute; inset: 0; opacity: 0; transition: opacity .18s; }
.model .shown { opacity: 1; }
.scrubber {
  position: relative;
  display: flex;
  align-items: center;
  gap: 14px;
  width: min(100%, 366px);
  padding: 7px 19px 7px 7px;
  margin-top: -12px;
  border-radius: 50px;
  color: white;
  font-size: 13px;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
}
.scrubber button { display: grid; place-items: center; flex: none; width: 44px; height: 44px; color: #172022; background: white; border-radius: 50%; }
.scrubber input { flex: 1; min-width: 0; height: 44px; cursor: pointer; appearance: none; background: transparent; }
.scrubber input::-webkit-slider-runnable-track { height: 5px; border-radius: 8px; background: linear-gradient(90deg, #fff var(--fill), #ffffff47 var(--fill)); }
.scrubber input::-webkit-slider-thumb { appearance: none; width: 18px; height: 18px; margin-top: -6.5px; border-radius: 50%; background: white; box-shadow: 0 1px 6px #0006; }
.scrubber input::-moz-range-track { height: 5px; border-radius: 8px; background: #ffffff47; }
.scrubber input::-moz-range-progress { height: 5px; background: white; }
.scrubber input::-moz-range-thumb { width: 18px; height: 18px; border-radius: 50%; background: white; border: none; }
@media (max-width: 850px) {
  .build-demo { grid-template-columns: minmax(0, 1fr); padding: 18px 0; gap: 20px; text-align: center; background: radial-gradient(ellipse 62% 36% at 50% 68%, #28595870, transparent); }
  .build-demo::before { mask-image: radial-gradient(ellipse 60% 42% at 50% 68%, #000, transparent); }
  h2 { font-size: clamp(26px, 7.4vw, 40px); }
  .sample-link { margin-top: 22px; }
  .model { width: min(100%, 340px); }
  .scrubber { gap: 10px; padding-right: 14px; font-size: 12px; }
}
</style>
