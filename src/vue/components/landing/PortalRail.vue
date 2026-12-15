<script setup>
import { portalGates, torchBusPower } from '@three/landing/portal-circuit.js'
import { layoutRail, maxDustPower, planRailDevices, railPower } from '@three/landing/portal-rail.js'
import { resolvePublicAssetUrl } from '@three/utils/public-asset-url.js'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'

const props = defineProps({ source: Boolean, circuit: { type: Object, required: true } })
const overlay = ref(null)
const routes = shallowRef([])
const repeaterModel = { 0: 'repeater', 90: 'repeater-down', 180: 'repeater-left' }
const sprite = (type, lit) => resolvePublicAssetUrl(`homepage/redstone-${type}${lit ? '-on' : ''}.png`)
const routesWithPower = computed(() => routes.value.map(({ tiles, repeaters, inverters }, index) => {
  const gate = index && props.circuit[portalGates[index - 1][0]]
  // The dust sitting on each gate's output lamp has already used one cell.
  let initial = props.source ? maxDustPower : 0
  if (gate) {
    const output = gate.kind === 'nand' ? torchBusPower(gate.input, gate.auxiliary, 0) : maxDustPower
    initial = gate.powered ? output - 1 : 0
  }
  return { tiles, repeaters, inverters, power: railPower(tiles, repeaters, initial, inverters) }
}))

let observer
onMounted(() => {
  const root = overlay.value.parentElement
  const anchors = root.querySelectorAll('[data-rail-source], .gate, .rail-lamp')
  function measure() {
    const origin = overlay.value.getBoundingClientRect()
    const tile = Number.parseFloat(getComputedStyle(overlay.value).getPropertyValue('--wire-tile'))
    const points = Array.from(anchors, (element) => {
      const rect = element.getBoundingClientRect()
      return { left: rect.left - origin.left, right: rect.right - origin.left, y: rect.top + rect.height / 2 - origin.top }
    })
    routes.value = layoutRail(points, origin.width, tile).map((tiles, index) => {
      // Plan for the weaker NAND branch so switching never moves a repeater.
      const kind = portalGates[index - 1]?.[1]
      const range = kind === 'nand' ? torchBusPower(true, false, 0) - 1 : maxDustPower - Number(index > 0)
      return { tiles, ...planRailDevices(tiles, range) }
    })
  }
  observer = new ResizeObserver(measure)
  for (const el of [...anchors, ...root.querySelectorAll('.signal-section, .home-header')])
    observer.observe(el)
  measure()
})
onBeforeUnmount(() => observer.disconnect())
</script>

<template>
  <div ref="overlay" class="portal-rail" aria-hidden="true">
    <template v-for="({ tiles, repeaters, inverters, power }, run) in routesWithPower" :key="run">
      <span
        v-for="(tile, index) in tiles" :key="index"
        class="rail-tile" :class="[`rail-tile--${tile.shape}`, { 'rail-repeater': repeaters.has(index) }]"
        :data-run="run" :data-power="power[index]"
        :style="{
          'left': `${tile.left}px`,
          'top': `${tile.top}px`,
          'width': `${tile.width}px`,
          'height': `${tile.height}px`,
          '--heading': `${tile.angle}deg`,
          '--brightness': power[index] / maxDustPower,
        }"
      >
        <img v-if="repeaters.has(index)" :src="sprite(repeaterModel[tile.angle], power[index])" alt="" draggable="false">
        <span v-if="inverters.has(index)" class="rail-inverter" :class="{ 'is-lit': power[index + 1] }">
          <img :src="sprite('gate', power[index + 1])" alt="" draggable="false">
        </span>
      </span>
    </template>
  </div>
</template>

<style scoped>
.portal-rail { --wire-tile: 32px; position: absolute; inset: 0; pointer-events: none; }
.rail-tile { position: absolute; image-rendering: pixelated; }
.rail-tile:not(.rail-repeater)::before, .rail-tile:not(.rail-repeater)::after {
  content: '';
  position: absolute;
  inset: 0;
  background-image: var(--signal-dust);
  background-size: 600% 100%;
  background-position: 0 0;
}
.rail-tile:not(.rail-repeater)::after { background-position-x: 60%; opacity: var(--brightness); transition: opacity 120ms; }
.rail-tile--corner { transform: rotate(var(--heading)); }
.rail-tile--corner:not(.rail-repeater)::before { background-position-x: 40%; }
.rail-tile--corner:not(.rail-repeater)::after { background-position-x: 100%; }
.rail-tile--across:not(.rail-repeater)::before { background: var(--dust-across) center / 100% 100%; }
.rail-tile--across:not(.rail-repeater)::after { background: var(--dust-across-on) center / 100% 100%; }
.rail-repeater, .rail-inverter {
  z-index: 1;
  filter: drop-shadow(0 4px 4px #000a);
}
.rail-repeater img, .rail-inverter {
  position: absolute;
  left: 50%;
  width: calc(var(--wire-tile) * 2);
  max-width: none;
  aspect-ratio: 1;
  image-rendering: auto;
}
.rail-repeater img { top: 50%; transform: translate(-50%, -42%); }
.rail-repeater[data-power="15"] img { filter: drop-shadow(0 0 5px #ff442b47); }
.rail-inverter { top: 100%; transform: translate(-38%, -62%); }
.rail-inverter img { width: 100%; }
.rail-inverter.is-lit::after {
  content: '';
  position: absolute;
  inset: 0;
  background: radial-gradient(circle at 38% 86%, #ff482d99, transparent 26%);
}

@media (max-width: 720px) { .portal-rail { --wire-tile: 24px; } }
@media (prefers-reduced-motion: reduce) { .rail-tile::after { transition: none !important; } }
</style>
