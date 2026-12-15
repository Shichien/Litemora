<script setup>
import { gateModels } from '@three/landing/portal-circuit.js'
import { resolvePublicAssetUrl } from '@three/utils/public-asset-url.js'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps({
  kind: { type: String, required: true },
  input: Boolean,
  auxiliary: Boolean,
  reverse: Boolean,
})
const emit = defineEmits(['toggle'])
const { t } = useI18n()
const name = computed(() => t(`home.circuit.${props.kind}`))
const model = computed(() => gateModels[props.kind])
const renderUrl = computed(() => resolvePublicAssetUrl(`homepage/circuit-${props.kind}-${Number(props.input)}${Number(props.auxiliary)}.png`))
const leverPosition = computed(() => {
  const [x, y, z] = model.value.lever
  const left = (x + 0.5) / model.value.width
  // Project the lever's mount using the same camera and frame as the bake.
  const offset = (7 * z - 4.4 * (y - 1 + 0.2)) / Math.hypot(7, 4.4)
  return { left: `${100 * (props.reverse ? 1 - left : left)}%`, top: `${50 + offset * 100 / 5.5}%` }
})
</script>

<template>
  <div class="gate" :class="{ 'is-reversed': reverse, 'gate--double': model.lever?.[1] === 2, 'gate--or': kind === 'or' }" role="group" :aria-label="name">
    <img class="gate__scene" :src="renderUrl" :width="model.width * 48" height="264" alt="" draggable="false">
    <button
      v-if="model.lever"
      type="button"
      class="gate__lever"
      :style="leverPosition"
      :aria-label="t('home.circuit.toggle', { gate: name })"
      :aria-pressed="auxiliary"
      @click="emit('toggle')"
    />
  </div>
</template>

<style scoped>
.gate {
  position: absolute;
  z-index: 2;
  left: 50%;
  top: var(--rail-y);
  width: var(--station-width);
  aspect-ratio: var(--gate-columns) / 5.5;
  transform: translate(-50%, -50%);
  pointer-events: none;
}

.gate__scene {
  display: block;
  width: 100%;
  height: auto;
  filter: drop-shadow(0 7px 6px #0008);
}

.is-reversed .gate__scene { transform: scaleX(-1); }

.gate__lever {
  position: absolute;
  width: 44px;
  height: 44px;
  transform: translate(-50%, -50%);
  border: 0;
  border-radius: 2px;
  background: transparent;
  cursor: pointer;
  pointer-events: auto;
}

.gate__lever:hover { background: #ffc79a16; }
.gate__lever:focus-visible { outline: 2px solid #ff8d73; outline-offset: 2px; }
</style>
