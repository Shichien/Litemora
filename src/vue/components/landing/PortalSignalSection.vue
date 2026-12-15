<script setup>
import { gateModels } from '@three/landing/portal-circuit.js'
import { resolvePublicAssetUrl } from '@three/utils/public-asset-url.js'
import PortalGate from './PortalGate.vue'

defineProps({
  as: { type: String, default: 'section' },
  kind: { type: String, default: '' },
  input: Boolean,
  auxiliary: Boolean,
  powered: Boolean,
  reverse: Boolean,
  terminal: Boolean,
})
const emit = defineEmits(['toggleInput'])
</script>

<template>
  <component
    :is="as"
    class="signal-section"
    :class="{ 'is-powered': powered, 'has-station': kind, 'is-terminal': terminal, 'is-reversed': reverse }"
    :style="{ '--gate-columns': gateModels[kind]?.width }"
    :data-signal="Number(powered)"
  >
    <PortalGate
      v-if="kind"
      :kind="kind" :input="input" :auxiliary="auxiliary" :reverse="reverse"
      @toggle="emit('toggleInput')"
    />
    <img
      v-if="terminal" class="rail-lamp"
      :src="resolvePublicAssetUrl(`homepage/redstone-lamp${powered ? '-on' : ''}.png`)"
      alt="" draggable="false"
    >
    <div class="signal-body">
      <slot />
    </div>
  </component>
</template>

<style scoped>
.signal-section {
  --rail-edge: calc(var(--signal-inset) + var(--signal-gutter) / 2);
  --rail-y: 84px;
  --gate-cell: min(38px, calc((100% - var(--rail-edge) * 2 - 56px) / 6));
  --station-width: calc(var(--gate-columns) * var(--gate-cell));
  position: relative;
  max-width: var(--signal-max);
  margin-inline: auto;
  padding: var(--signal-pad-top) var(--show-edge) 0;
}

.has-station { padding-top: 158px; }
.has-station:has(.gate--double) { padding-top: 208px; }
.has-station:has(.gate--or) { --rail-y: 106px; padding-top: 174px; }
.signal-body { position: relative; min-width: 0; }

.rail-lamp {
  position: absolute;
  top: var(--rail-y);
  left: var(--rail-edge);
  width: 68px;
  z-index: 2;
  transform: translate(-50%, -50%);
  pointer-events: none;
}

.is-powered .rail-lamp { filter: drop-shadow(0 0 9px #ffad515e); }

@media (max-width: 720px) {
  .has-station:not(.is-reversed) { padding-inline: var(--signal-inset) var(--show-edge); }
  .signal-section {
    padding-right: var(--signal-inset);
    --rail-y: 74px;
    --gate-cell: min(33px, calc((100% - var(--rail-edge) * 2 - 48px) / 6));
  }
  .has-station { padding-top: 132px; }
  .has-station:has(.gate--double) { padding-top: 180px; }
  .has-station:has(.gate--or) { --rail-y: 94px; padding-top: 150px; }
  .rail-lamp { width: 48px; }
}
</style>
