<script setup>
import { checkSpaceNameAvailability, claimGallerySpace } from '@three/gallery/gallery-api.js'
import { resolvePublicAssetUrl } from '@three/utils/public-asset-url.js'
import { buildSpaceUrl, isValidSpaceName, normalizeSpaceName } from '@three/utils/space-context.js'
import ProviderIcon from '@ui-components/auth/ProviderIcon.vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps({
  session: Object,
  powered: Boolean,
  authProviders: { type: Array, default: () => [] },
  authenticating: Boolean,
  authError: String,
  providerLabel: { type: Function, default: provider => provider?.label || '登录' },
})
const emit = defineEmits(['login'])
const { t } = useI18n()
const times = ['day', 'dusk', 'night']
const time = ref('day')
const name = ref('')
const input = ref(null)
const slug = computed(() => normalizeSpaceName(name.value))
const valid = computed(() => isValidSpaceName(slug.value))
const address = computed(() => `litemora.art/${valid.value ? slug.value : 'your-space'}`)
const error = ref('')
const busy = ref(false)
const copied = ref(false)
const loginOpen = ref(false)
let resetCopy
const art = file => resolvePublicAssetUrl(`homepage/cabin/${file}.webp`)

watch(name, () => {
  error.value = ''
  copied.value = false
})
onBeforeUnmount(() => clearTimeout(resetCopy))

function suggest() {
  const pick = list => list[Math.floor(Math.random() * list.length)]
  const first = pick(['amber', 'moss', 'lunar', 'spruce', 'copper', 'maple', 'ember', 'ruby'])
  const last = pick(['valley', 'isle', 'ridge', 'grove', 'harbor', 'hills', 'cove', 'craft'])
  name.value = `${first}-${last}-${Math.floor(10 + Math.random() * 90)}`
  input.value.focus()
  input.value.select()
}

async function copyAddress() {
  const preview = address.value
  try {
    await navigator.clipboard.writeText(`https://${preview}`)
    if (preview !== address.value)
      return
    copied.value = true
    error.value = ''
    clearTimeout(resetCopy)
    resetCopy = setTimeout(
      () => {
        copied.value = false
      },
      2000,
    )
  }
  catch {
    error.value = t('home.showcase.copyFailed')
  }
}

async function submit() {
  if (busy.value || !valid.value)
    return
  if (!props.session?.account?.id) {
    loginOpen.value = true
    return
  }
  const spaceName = slug.value
  const session = props.session
  error.value = ''
  busy.value = true
  try {
    const availability = await checkSpaceNameAvailability(spaceName, session)
    if (!availability?.available) {
      error.value = t('home.create.error.duplicate')
      return
    }
    await claimGallerySpace({ spaceName, displayName: spaceName, session })
    window.location.href = buildSpaceUrl(spaceName)
  }
  catch {
    error.value = t('home.create.error.failed')
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="space-studio" :class="[`time-${time}`, { powered }]">
    <div class="landscape" aria-hidden="true">
      <img v-for="light in times" :key="light" :src="art(light)" :class="{ active: time === light }" :loading="light === time ? 'eager' : 'lazy'" decoding="async" alt="" draggable="false">
    </div>
    <div class="scenery">
      <div class="island">
        <img class="cabin" :src="art('layer-14')" :alt="t('home.showcase.cabin')" width="820" height="820" loading="eager" decoding="async" draggable="false">
        <img class="windows" :src="art('glow')" alt="" width="820" height="820" loading="eager" decoding="async" draggable="false">
      </div>
      <div class="frost lighting" role="group" :aria-label="t('home.showcase.scene')" :style="{ '--index': times.indexOf(time) }">
        <button
          v-for="light in times" :key="light" type="button" :aria-label="t(`home.showcase.${light}`)"
          :title="t(`home.showcase.${light}`)" :aria-pressed="time === light" @click="time = light"
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <template v-if="light === 'day'">
              <circle cx="12" cy="12" r="4.1" />
              <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
            </template>
            <path v-else-if="light === 'dusk'" d="M7 15a5 5 0 0 1 10 0M2 15h20M5 19h14M12 4v2M4.5 8 6 9.5M19.5 8 18 9.5" />
            <path v-else d="M20.8 14.3A9.1 9.1 0 0 1 9.7 3.2a9.1 9.1 0 1 0 11.1 11.1Z" />
          </svg>
        </button>
      </div>
    </div>
    <form class="studio-form" :aria-busy="busy" @submit.prevent="submit">
      <h2>{{ t('home.create.title1') }}<span>{{ t('home.create.title2') }}</span></h2>
      <div class="name-field frost">
        <input
          ref="input" v-model="name" type="text" maxlength="63" autocomplete="off" autocapitalize="none" spellcheck="false"
          :placeholder="t('home.showcase.input')" :aria-label="t('home.showcase.input')" :disabled="busy"
          :aria-invalid="!!name && !valid" aria-describedby="space-message"
        >
        <button type="button" :title="t('home.showcase.random')" :aria-label="t('home.showcase.random')" :disabled="busy" @click="suggest">
          <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 6h2c6 0 7 12 13 12h3m-3-3 3 3-3 3M3 18h2c2.3 0 3.6-1.7 5-3.6m4-5c1.5-2 2.7-3.4 4-3.4h3m-3-3 3 3-3 3" />
          </svg>
        </button>
      </div>
      <div class="address" :class="{ valid }">
        <span :title="address">{{ address }}</span>
        <button type="button" :disabled="!valid" :aria-label="t('home.showcase.copy')" :title="t('home.showcase.copy')" @click="copyAddress">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path v-if="copied" d="m4 12 5 5L20 6" />
            <template v-else>
              <rect x="8" y="8" width="12" height="13" rx="3" />
              <path d="M15 5a3 3 0 0 0-3-2H6a3 3 0 0 0-3 3v7a3 3 0 0 0 2 3" />
            </template>
          </svg>
        </button>
      </div>
      <button class="create-button" type="submit" :disabled="!valid || busy || authenticating">
        {{ t(busy ? 'home.showcase.creating' : session?.account?.id ? 'home.create.submit' : 'home.showcase.signIn') }}
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="19" height="19" aria-hidden="true">
          <path d="M4 12h16m-7-7 7 7-7 7" />
        </svg>
      </button>
      <div v-if="loginOpen && !session?.account?.id" class="auth-choices" aria-live="polite">
        <p v-if="!authProviders.length">
          {{ t('home.nav.unavailable') }}
        </p>
        <button v-for="provider in authProviders" :key="provider.id" type="button" :disabled="authenticating" @click="emit('login', provider.id)">
          <span class="provider-mark"><ProviderIcon :provider="provider.id" /></span>
          {{ authenticating ? t('home.showcase.signingIn') : providerLabel(provider) }}
        </button>
        <p v-if="authError" class="auth-error" role="alert">
          {{ authError }}
        </p>
      </div>
      <div id="space-message" role="status" aria-live="polite">
        <span v-if="name && !valid">{{ t('home.create.error.invalid') }}</span>
        <span v-else-if="error">{{ error }}</span>
        <span v-else-if="copied" class="success">{{ t('home.showcase.copied') }}</span>
      </div>
    </form>
  </div>
</template>

<style scoped>
.space-studio {
  position: relative;
  isolation: isolate;
  display: grid;
  grid-template-columns: minmax(300px, .88fr) 1.12fr;
  align-items: center;
  padding: clamp(42px, 5.5vw, 76px) 6%;
  min-height: 510px;
  border-radius: var(--show-radius);
  box-shadow: inset 0 0 0 1px #ffffff24, 0 22px 68px #0004;
  background: #261f36;
  overflow: hidden;
  color: white;
}
.landscape, .landscape img, .landscape::after, .scenery { position: absolute; inset: 0; }
.landscape { z-index: 0; }
.landscape img { width: 100%; height: 100%; object-fit: cover; opacity: 0; transition: opacity .55s; }
.landscape img.active { opacity: 1; }
.landscape::after { content: ''; background: linear-gradient(90deg, #060e21e6, #081023b8 30%, transparent 67%), linear-gradient(0deg, #10092260, transparent 52%); }
.scenery { z-index: 1; left: 43%; display: grid; place-items: center; }
.island { position: relative; width: min(84%, 436px); margin: 3% 0 0 6%; pointer-events: none; }
.cabin { filter: drop-shadow(0 20px 15px #12102177) saturate(.88) brightness(.97); }
.time-dusk .cabin { filter: drop-shadow(0 24px 16px #100e3580) saturate(.85) sepia(.14) brightness(.87); }
.time-night .cabin { filter: drop-shadow(0 18px 22px #080816c4) brightness(.67) saturate(.85); }
.windows { position: absolute; inset: 0; mix-blend-mode: screen; opacity: .65; transition: opacity .45s; }
.time-night .windows, .powered .windows { opacity: 1; }
.time-day .windows { opacity: .14; }
.lighting {
  position: absolute;
  top: 24px;
  right: 26px;
  display: flex;
  border-radius: 99px;
  padding: 4px;
}
.lighting::before {
  content: '';
  position: absolute;
  top: 4px;
  left: 4px;
  width: 44px;
  height: 44px;
  border-radius: inherit;
  background: #fff;
  box-shadow: 0 3px 10px #0002;
  transform: translateX(calc(var(--index) * 100%));
  transition: transform .44s var(--show-spring);
}
.lighting button, .name-field button, .address button { display: grid; place-items: center; flex: 0 0 44px; width: 44px; height: 44px; border-radius: 50%; }
.lighting button { position: relative; color: white; }
.lighting button[aria-pressed=true] { color: #22212a; }
.studio-form {
  position: relative;
  z-index: 1;
  grid-column: 1;
  width: 100%;
  max-width: 378px;
  min-width: 0;
}
.studio-form h2 { margin: 0 0 36px; font-size: clamp(40px, 4vw, 58px); letter-spacing: -.045em; font-weight: 650; line-height: 1.14; }
.studio-form h2 span { display: block; color: #deeafa; }
.time-dusk h2 span { color: #ffe1ca; }
.name-field {
  display: flex;
  align-items: center;
  padding: 3px 5px 3px 19px;
  border-radius: 16px;
  --glass-tint: #e5ebff1a;
  transition: box-shadow .22s;
}
.studio-form .name-field:focus-within { border-color: #ffffffbf; box-shadow: 0 0 0 4px #ffffff20; }
.name-field input { flex: 1; min-width: 0; background: transparent; font-size: 17px; outline: none; color: white; }
.name-field input::placeholder { color: #fffd; }
.name-field button:hover { background: #ffffff17; }
.name-field svg { transition: transform .42s var(--show-spring); }
.name-field button:active svg { transform: rotate(22deg); }
.address { display: flex; align-items: center; padding-left: 4px; margin: 4px 0 16px; font: 500 14px/1.4 var(--rs-font-body); color: #e3deeb; }
.address > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; user-select: all; }
.address.valid { color: white; }
.address button:disabled { opacity: .45; }
.create-button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  width: 100%;
  height: 52px;
  border-radius: 16px;
  background: #fff;
  color: #1a1821;
  font-size: 16px;
  font-weight: 650;
  box-shadow: 0 6px 20px #09091725;
}
.create-button:disabled { background: #c9d4e1; color: #414957; box-shadow: none; }
.create-button svg { transition: transform .42s var(--show-spring); }
.create-button:hover:enabled svg { transform: translateX(4px); }
#space-message { color: #ffcfba; font-size: 13px; line-height: 1.5; }
#space-message:not(:empty) { margin-top: 14px; }
.success { color: #beffd8; }
.auth-choices { display: grid; gap: 8px; margin-top: 12px; }
.auth-choices > button { display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 7px 12px; border-radius: 12px; color: white; text-align: left; background: #ffffff12; }
.auth-choices > button:hover:not(:disabled) { background: #ffffff24; }
.auth-choices > button:disabled { opacity: .6; }
.provider-mark { display: grid; place-items: center; width: 28px; height: 28px; flex: none; border-radius: 50%; color: #24212a; background: white; font-weight: 700; overflow: hidden; }
.provider-mark :deep(svg) { width: 20px; height: 20px; }
.auth-choices p { margin: 4px 6px; color: #ffe1ca; font-size: 13px; }
@media (max-width: 800px) {
  .space-studio { grid-template-columns: 100%; padding: 0 clamp(20px, 6vw, 42px) 28px; min-height: 0; }
  .scenery { position: relative; inset: auto; min-height: 268px; padding-top: 32px; }
  .landscape img { object-position: 65% center; }
  .landscape::after { background: linear-gradient(0deg, #081125 0%, #081125dd 31%, transparent 67%); }
  .island { width: min(110%, 307px); margin: 6% 0 0; }
  .studio-form { justify-self: center; max-width: 410px; margin-top: 12px; }
  .studio-form h2 { font-size: clamp(25px, 6.5vw, 38px); margin-bottom: 22px; line-height: 1.17; }
  .studio-form h2 span { display: inline; }
  .studio-form h2:lang(en) span::before { content: ' '; }
  .lighting { top: 12px; right: -6px; }
  .address { margin-bottom: 8px; font-size: 13px; }
  .name-field { padding-left: 12px; }
}
@media (max-width: 375px) {
  .space-studio { padding-inline: 16px; }
  .studio-form h2 { font-size: 24px; }
  .scenery { min-height: 242px; }
}
</style>
