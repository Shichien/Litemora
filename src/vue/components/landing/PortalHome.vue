<script setup>
import { isLocalDevAuthSession } from '@three/auth/admin-auth.js'
import { fetchDiscoverProjectionFeed } from '@three/gallery/gallery-api.js'
import { normalizeThumbnailSky, THUMBNAIL_SKIES } from '@three/gallery/thumbnail-skies.js'
import { getStaticThumbnailUrl, loadThumbnailManifest } from '@three/gallery/world-thumbnails.js'
import { portalGates, tracePortalCircuit } from '@three/landing/portal-circuit.js'
import { resolvePublicAssetUrl } from '@three/utils/public-asset-url.js'
import ProviderIcon from '@ui-components/auth/ProviderIcon.vue'
import RedstoneCredits from '@ui-components/redstone/RedstoneCredits.vue'
import { useGalleryAuth } from '@ui/composables/useGalleryAuth.js'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { PLACEHOLDER_BUILD_COUNT } from './portal-scenes.js'
import PortalBuildDemo from './PortalBuildDemo.vue'
import PortalDiscoverCard from './PortalDiscoverCard.vue'
import PortalDoorModule from './PortalDoorModule.vue'
import PortalFeatures from './PortalFeatures.vue'
import PortalRail from './PortalRail.vue'
import PortalSignalSection from './PortalSignalSection.vue'
import PortalSpaceStudio from './PortalSpaceStudio.vue'

const { t, locale } = useI18n()
const authMenuOpen = ref(false)
const authMenuRef = ref(null)
const authTriggerRef = ref(null)
const {
  authProviders,
  authSession,
  isAuthenticating,
  authError,
  isLoggedIn,
  currentAccount,
  providerLabel,
  loginWithProvider,
  logout: signOut,
} = useGalleryAuth({
  onAuthenticated: () => {
    authMenuOpen.value = false
  },
})
const discoverFeedItems = ref([])
const discoverError = ref('')
const discoverLoading = ref(true)
const thumbnailManifest = ref({})

function handleDocumentClick(event) {
  if (!authMenuRef.value?.contains?.(event.target)) {
    authMenuOpen.value = false
  }
}

function shuffleItems(items = []) {
  const copy = [...items]
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1))
    const current = copy[index]
    copy[index] = copy[swapIndex]
    copy[swapIndex] = current
  }
  return copy
}

async function loadDiscoverFeed() {
  discoverLoading.value = true
  discoverError.value = ''
  try {
    const payload = await fetchDiscoverProjectionFeed(12)
    const items = Array.isArray(payload?.items) ? payload.items : []
    discoverFeedItems.value = shuffleItems(items).filter(item => item?.routeId && item?.space)
  }
  catch {
    discoverFeedItems.value = []
    discoverError.value = t('home.showcase.discoverError')
  }
  finally {
    discoverLoading.value = false
  }
}

async function loadThumbnails() {
  thumbnailManifest.value = await loadThumbnailManifest()
}

function handleGalleryChanged() {
  void loadDiscoverFeed()
}

// Auth State
const currentAccountName = computed(() => {
  const account = currentAccount.value
  return account?.name || account?.email || account?.id || 'Guest'
})
const currentAccountEmail = computed(() => {
  const account = currentAccount.value
  return account?.email || (isLocalDevAuthSession(authSession.value) ? 'local@litemora.dev' : '')
})
const currentAccountRole = computed(() => isLocalDevAuthSession(authSession.value) ? 'Admin' : 'Member')
const currentAccountAvatar = computed(() => currentAccount.value?.avatar || '')
const currentAccountInitial = computed(() => currentAccountName.value.slice(0, 1).toUpperCase() || 'L')

function logout() {
  signOut()
  authMenuOpen.value = false
}

function closeAuthMenu() {
  if (authMenuOpen.value) {
    authMenuOpen.value = false
    authTriggerRef.value?.focus()
  }
}

function hashString(value = '') {
  let hash = 0
  for (const char of String(value)) {
    hash = ((hash * 31) + char.charCodeAt(0)) | 0
  }
  return Math.abs(hash)
}

function buildDiscoverCard(item) {
  if (!item || typeof item !== 'object') {
    return null
  }

  const routeId = String(item.routeId || item.projectionSlug || item.id || '').trim()
  const spaceName = String(item.space || '').trim()
  if (!routeId || !spaceName) {
    return null
  }

  const ownerName = String(item.ownerName || spaceName).trim()
  // Admin-uploaded thumbnail → static capture from the manifest → iso placeholder.
  const imageUrl = String(item.thumbnailDataUrl || '').trim()
    || getStaticThumbnailUrl(thumbnailManifest.value, spaceName, routeId)
  return {
    title: String(item.title || 'World').trim(),
    author: ownerName,
    url: `/${spaceName}/worlds/${routeId}`,
    imageUrl,
    thumbnailSky: normalizeThumbnailSky(item.thumbnailSky),
    ownerAvatar: String(item.ownerAvatar || '').trim(),
    spaceLabel: spaceName,
    routeId,
    variant: hashString(`${spaceName}/${routeId}`) % PLACEHOLDER_BUILD_COUNT,
  }
}

const discoverQuery = ref('')
const showAllDiscover = ref(false)
const works = computed(() => discoverFeedItems.value.map(buildDiscoverCard).filter(Boolean))
const filteredDiscoverSpaces = computed(() => {
  const query = discoverQuery.value.trim().toLocaleLowerCase()
  return works.value.filter(work => [work.title, work.author, work.spaceLabel, work.routeId]
    .some(value => value.toLocaleLowerCase().includes(query)))
})
const discoverSpaces = computed(() => showAllDiscover.value
  ? filteredDiscoverSpaces.value
  : filteredDiscoverSpaces.value.slice(0, 6))

// ---------------------------------------------------------------------------
// Visuals: hero build, signal rail, section power
// ---------------------------------------------------------------------------
const logoUrl = resolvePublicAssetUrl('logo.webp')
const rootStyle = {
  '--signal-dust': `url("${resolvePublicAssetUrl('homepage/redstone-rail.png')}")`,
  '--dust-across': `url("${resolvePublicAssetUrl('homepage/redstone-wire-horizontal.png')}")`,
  '--dust-across-on': `url("${resolvePublicAssetUrl('homepage/redstone-wire-horizontal-on.png')}")`,
}

const prefersReducedMotion = typeof window !== 'undefined'
  && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// The wall lever is powered when the door is closed.
const doorOpen = ref(false)

// ---------------------------------------------------------------------------
// Logo easter egg: three quick clicks open the demo circuit.
// ---------------------------------------------------------------------------
const LOGO_CLICK_WINDOW_MS = 900
const eggClicks = ref(0)
const eggActive = ref(false)
let eggClickTimer = 0
let eggResetTimer = 0

const heroPowered = computed(() => !doorOpen.value)
const switches = ref(Object.fromEntries(portalGates.map(([name, , initial]) => [name, initial])))
const circuit = computed(() => tracePortalCircuit(heroPowered.value, switches.value))

function scrollToSection(id) {
  document.getElementById(id)?.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'start' })
}

function handleLogoClick() {
  const now = Date.now()
  if (now - eggClickTimer > LOGO_CLICK_WINDOW_MS) {
    eggClicks.value = 0
  }
  eggClickTimer = now
  eggClicks.value += 1

  if (eggClicks.value < 3) {
    return
  }

  eggClicks.value = 0
  eggActive.value = true
  // The hidden input uses the same circuit as the visible lever.
  doorOpen.value = true
  window.clearTimeout(eggResetTimer)
  eggResetTimer = window.setTimeout(() => {
    eggActive.value = false
  }, 2600)
}

onMounted(() => {
  // The landing page mounts asynchronously, after the browser's fragment jump.
  const target = document.getElementById(window.location.hash.slice(1))
  if (target?.matches('.signal-section'))
    target.scrollIntoView({ behavior: 'instant', block: 'start' })
  window.addEventListener('gallery:changed', handleGalleryChanged)
  document.addEventListener('click', handleDocumentClick)
  void loadDiscoverFeed()
  void loadThumbnails()
})

onBeforeUnmount(() => {
  window.clearTimeout(eggResetTimer)
  window.removeEventListener('gallery:changed', handleGalleryChanged)
  document.removeEventListener('click', handleDocumentClick)
})
</script>

<template>
  <main :lang="locale" class="Litemora-home rs-bg-deepslate" :class="{ 'is-powered': heroPowered }" :style="rootStyle">
    <!-- Header -->
    <header class="home-header">
      <h1 class="hero-title">
        <button
          type="button"
          class="hero-title-badge"
          :class="{ 'is-egg': eggActive }"
          :aria-label="eggActive ? 'Litemora 彩蛋已触发' : 'Litemora'"
          @click="handleLogoClick"
        >
          <img :src="logoUrl" alt="" class="hero-title-icon">
        </button>
        <a href="/" class="hero-title-word">Litemora</a>
      </h1>
      <div class="hero-actions">
        <a class="browse" href="#discover" @click.prevent="scrollToSection('discover')">
          <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" /><path d="m16 8-2.4 5.6L8 16l2.4-5.6z" />
          </svg>
          <span>{{ t('home.discover.title') }}</span>
        </a>
        <a class="create" href="#create-space" @click.prevent="scrollToSection('create-space')">
          <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="2" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg>
          {{ t('home.create.submit') }}
        </a>
      </div>
      <nav ref="authMenuRef" class="nav-links" :aria-label="t('home.nav.account')" @keydown.esc="closeAuthMenu">
        <div class="auth-popover">
          <button
            ref="authTriggerRef"
            type="button"
            class="auth-trigger"
            :class="{ active: authMenuOpen }"
            :aria-expanded="authMenuOpen"
            :aria-label="isLoggedIn ? currentAccountName : t('home.nav.signIn')"
            :title="isLoggedIn ? currentAccountName : t('home.nav.signIn')"
            @click="authMenuOpen = !authMenuOpen"
          >
            <span v-if="isLoggedIn" class="auth-avatar">
              <img v-if="currentAccountAvatar" :src="currentAccountAvatar" alt="">
              <span v-else>{{ currentAccountInitial }}</span>
            </span>
            <ProviderIcon v-else provider="github" />
          </button>

          <div v-if="authMenuOpen" class="auth-menu">
            <template v-if="isLoggedIn">
              <div class="auth-menu-header">
                <div class="menu-account-copy">
                  <strong>{{ currentAccountName }}</strong>
                  <span>{{ currentAccountEmail || currentAccountRole }}</span>
                </div>
              </div>

              <button type="button" class="auth-menu-item placeholder" @click="authMenuOpen = false">
                <span class="menu-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 14a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z" />
                    <path d="M4 20a8 8 0 0 1 16 0" />
                  </svg>
                </span>
                <span>Account Settings</span>
              </button>
              <button type="button" class="auth-menu-item placeholder" @click="authMenuOpen = false">
                <span class="menu-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="12" cy="12" r="3" />
                    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82 2 2 0 1 1-2.83 2.83 1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51 2 2 0 1 1-4 0 1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33 2 2 0 1 1-2.83-2.83 1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1 2 2 0 1 1 0-4 1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82 2 2 0 1 1 2.83-2.83 1.65 1.65 0 0 0 1.82.33h.01A1.65 1.65 0 0 0 10 2.6a2 2 0 1 1 4 0 1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33 2 2 0 1 1 2.83 2.83 1.65 1.65 0 0 0-.33 1.82v.01A1.65 1.65 0 0 0 21.4 10a2 2 0 1 1 0 4 1.65 1.65 0 0 0-1.510 1Z" />
                  </svg>
                </span>
                <span>Preferences</span>
              </button>
              <button type="button" class="auth-menu-item danger" @click="logout">
                <span class="menu-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                    <path d="m16 17 5-5-5-5" />
                    <path d="M21 12H9" />
                  </svg>
                </span>
                <span>Log out</span>
              </button>
            </template>

            <template v-else>
              <div class="auth-menu-title">
                {{ t('home.nav.signIn') }}
              </div>
              <p v-if="!authProviders.length" class="auth-menu-error">
                {{ t('home.nav.unavailable') }}
              </p>
              <button
                v-for="provider in authProviders"
                :key="provider.id"
                type="button"
                class="auth-menu-item"
                :disabled="isAuthenticating"
                @click="loginWithProvider(provider.id)"
              >
                <span class="menu-icon" aria-hidden="true">
                  <ProviderIcon :provider="provider.id" />
                </span>
                <span>{{ isAuthenticating ? '登录中...' : providerLabel(provider) }}</span>
              </button>
              <p v-if="authError" class="auth-menu-error" role="alert">
                {{ authError }}
              </p>
            </template>
          </div>
        </div>
      </nav>
    </header>

    <!-- Redstone door module -->
    <PortalSignalSection id="redstone" class="door-module-section" :powered="heroPowered">
      <PortalDoorModule :open="doorOpen" @toggle="doorOpen = !doorOpen" />
    </PortalSignalSection>

    <!-- Build showcase -->
    <PortalSignalSection
      id="manifesto"
      class="build-section"
      v-bind="circuit.manifesto"
      @toggle-input="switches.manifesto = !switches.manifesto"
    >
      <PortalBuildDemo />
    </PortalSignalSection>

    <!-- Interactive exhibits -->
    <PortalSignalSection
      id="features"
      class="features-section"
      v-bind="circuit.features"
      @toggle-input="switches.features = !switches.features"
    >
      <PortalFeatures :works="works" :powered="circuit.features.powered" />
    </PortalSignalSection>

    <!-- Create -->
    <PortalSignalSection
      id="create-space"
      class="action-section"
      v-bind="circuit.create"
    >
      <PortalSpaceStudio
        :session="authSession"
        :powered="circuit.create.powered"
        :auth-providers="authProviders"
        :authenticating="isAuthenticating"
        :auth-error="authError"
        :provider-label="providerLabel"
        @login="loginWithProvider"
      />
    </PortalSignalSection>

    <!-- Discover -->
    <PortalSignalSection
      id="discover"
      class="discover-section"
      v-bind="circuit.discover"
      @toggle-input="switches.discover = !switches.discover"
    >
      <div class="discover-tools">
        <h2 class="section-heading">
          {{ t('home.discover.title') }}
        </h2>
        <div class="discover-search">
          <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m16 16 4 4" /></svg>
          <input v-model="discoverQuery" type="search" :placeholder="t('home.showcase.search')" :aria-label="t('home.showcase.search')" @input="showAllDiscover = false">
          <button v-if="discoverQuery" type="button" :aria-label="t('home.showcase.clear')" @click="discoverQuery = ''; showAllDiscover = false">
            ×
          </button>
        </div>
      </div>
      <p v-if="discoverError" class="discover-message" role="alert">
        {{ t('home.showcase.discoverError') }}
        <button type="button" class="rs-btn rs-btn--sm" @click="loadDiscoverFeed">
          {{ t('home.showcase.retry') }}
        </button>
      </p>
      <p v-else-if="discoverLoading" class="discover-message" role="status">
        {{ t('home.showcase.loading') }}
      </p>
      <p v-else-if="!discoverSpaces.length" class="discover-message">
        {{ discoverQuery ? t('home.showcase.noResults') : t('home.showcase.empty') }}
      </p>
      <div v-else class="discover-grid" :class="{ 'is-even': discoverSpaces.length === 4 }">
        <PortalDiscoverCard
          v-for="(space, index) in discoverSpaces"
          :key="space.url"
          :space="space"
          :sky="space.thumbnailSky || THUMBNAIL_SKIES[index % THUMBNAIL_SKIES.length]"
        />
      </div>
      <button v-if="!showAllDiscover && filteredDiscoverSpaces.length > discoverSpaces.length" type="button" class="discover-more frost" @click="showAllDiscover = true">
        {{ t('home.showcase.more') }} <span aria-hidden="true">↓</span>
      </button>
    </PortalSignalSection>

    <!-- Footer -->
    <PortalSignalSection
      as="footer"
      class="home-footer"
      terminal
      v-bind="circuit.footer"
    >
      <RedstoneCredits class="home-credits" variant="inline" />
      <p>{{ t('home.footer') }}</p>
      <a class="home-docs" href="/docs/api/">{{ t('home.documentation') }}</a>
    </PortalSignalSection>
    <PortalRail :source="heroPowered" :circuit="circuit" />
  </main>
</template>

<style scoped>
.Litemora-home {
  --signal-inset: 16px;
  --signal-gutter: 88px;
  --signal-max: 1376px;
  --signal-pad-top: 128px;
  --show-radius: 26px;
  --show-spring: cubic-bezier(.2, .8, .2, 1);
  --show-font: var(--rs-font-body);
  --show-edge: calc(var(--signal-inset) + var(--signal-gutter));
  --show-gap: clamp(16px, 1.6vw, 24px);
  --rs-text: #f6f5f4;
  --rs-text-2: #a7a8af;
  position: relative;
  min-height: 100vh;
  overflow-x: clip;
  color: var(--rs-text);
  font-family: var(--rs-font-body);
  -webkit-font-smoothing: antialiased;
}

/* Warm light from the hero build, fading out down the page. */
.Litemora-home::before {
  content: '';
  position: absolute;
  inset: 0 0 auto;
  height: 1100px;
  background:
    radial-gradient(48% 44% at 72% 38%, rgba(255, 70, 40, 0.07), transparent 70%),
    linear-gradient(180deg, rgba(8, 9, 11, 0) 0%, rgba(8, 9, 11, 0.4) 100%);
  opacity: 0.6;
  transition: opacity 0.8s;
  pointer-events: none;
}

.Litemora-home.is-powered::before {
  opacity: 1;
}

.Litemora-home > :not(.portal-rail) {
  position: relative;
}

.Litemora-home :deep(.frost) {
  border: 1px solid #ffffff24;
  background: var(--glass-tint, #2223288c);
  box-shadow: inset 0 1px #ffffff17, 0 6px 22px #0002;
  -webkit-backdrop-filter: blur(22px) saturate(180%);
  backdrop-filter: blur(22px) saturate(180%);
  font-family: var(--show-font);
}

.Litemora-home :deep(.build-demo img),
.Litemora-home :deep(.space-studio img) { image-rendering: auto; }

.Litemora-home :deep(:is(button, a, input[type=range]):focus-visible) {
  outline: 2px solid white;
  outline-offset: 3px;
}

/* One masthead keeps the world visible above the fold. */
.home-header {
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 24px;
  max-width: var(--signal-max);
  margin: auto;
  padding: 26px var(--show-edge);
}
.hero-title, .hero-actions, .hero-actions a { display: flex; align-items: center; }
.hero-title { gap: 12px; margin-right: auto; }
.hero-title-badge { width: 46px; height: 46px; flex: none; border-radius: 12px; overflow: hidden; transition: transform .25s var(--show-spring); }
.hero-title-badge:hover { transform: rotate(-6deg); }
.hero-title-badge.is-egg { box-shadow: var(--rs-glow); transform: rotate(12deg); }
.hero-title-icon { width: 100%; height: 100%; image-rendering: auto; }
.hero-title-word { padding-top: 7px; font: 400 30px/1 var(--rs-font-pixel); color: white; }
.hero-actions { gap: 26px; font-size: 15px; font-weight: 600; }
.hero-actions a { gap: 7px; min-height: 44px; justify-content: center; transition: color .22s, transform .22s; }
.browse { color: #dddde1; }
.browse:hover { color: white; }
.create { background: #faf9f7; color: #19181a; border-radius: 99px; padding-inline: 18px 21px; }
.hero-actions a:hover { transform: translateY(-2px); }
.hero-actions a:active { transform: scale(.97); }
.door-module-section { --signal-pad-top: 0px; scroll-margin-top: 100px; }
.auth-popover { position: relative; }

.auth-trigger {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 50%;
  background: #ffffff0f;
  color: var(--rs-text);
  cursor: pointer;
}

.auth-trigger:hover,
.auth-trigger.active {
  background: var(--rs-bg-3);
  border-color: var(--rs-line-strong);
}

.auth-avatar {
  display: grid;
  place-items: center;
  flex: none;
  width: 26px;
  height: 26px;
  overflow: hidden;
  border-radius: 2px;
  background: var(--rs-bg-4);
  font-weight: 700;
  font-size: 13px;
}

.auth-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.auth-menu {
  position: absolute;
  z-index: 30;
  top: calc(100% + 8px);
  right: 0;
  width: 280px;
  padding: 8px;
  border: 1px solid var(--rs-line-strong);
  border-radius: 18px;
  background: rgba(15, 17, 20, 0.97);
  box-shadow: var(--rs-shadow);
}

.auth-menu-title {
  padding: 8px 10px 10px;
  color: var(--rs-text-3);
  font-size: 12px;
  letter-spacing: 0.04em;
}

.auth-menu-header {
  padding: 10px 10px 12px;
  margin-bottom: 4px;
  border-bottom: 1px solid var(--rs-line);
}

.menu-account-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.menu-account-copy strong {
  font-size: 14px;
}

.menu-account-copy span {
  color: var(--rs-text-3);
  font-size: 12px;
}

.auth-menu-item {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 10px;
  border: 0;
  border-radius: var(--rs-radius);
  background: transparent;
  color: var(--rs-text);
  font: 500 14px/1.2 var(--rs-font-body);
  text-align: left;
  cursor: pointer;
}

.auth-menu-item:hover:not(:disabled) {
  background: var(--rs-bg-3);
}

.auth-menu-item:focus-visible {
  outline: 2px solid var(--rs-red-hot);
  outline-offset: -2px;
}

.auth-menu-item:disabled {
  opacity: 0.55;
  cursor: wait;
}

.auth-menu-item.placeholder {
  color: var(--rs-text-2);
}

.auth-menu-item.danger {
  color: #ff8a78;
}

.menu-icon {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: var(--rs-radius);
  background: var(--rs-bg-0);
  box-shadow: inset 0 0 0 1px var(--rs-line);
}

.auth-menu-error {
  margin: 6px 10px 4px;
  color: #ff8a78;
  font-size: 12px;
  line-height: 1.5;
}

/* ---------------------------------------------------------------- Discover */
.discover-tools { display: flex; align-items: center; justify-content: space-between; gap: 22px; }
.section-heading { margin: 0; font-weight: 650; font-size: clamp(32px, 3.25vw, 48px); line-height: 1.18; letter-spacing: -.04em; }
.discover-search { display: flex; align-items: center; gap: 10px; width: min(45%, 310px); padding-inline: 16px 4px; background: #ffffff0c; border: 1px solid #ffffff14; border-radius: 14px; color: white; transition: background .22s, border-color .22s; }
.discover-search:focus-within { border-color: #ffffff66; background: #ffffff14; }
.discover-search svg { flex: none; opacity: .76; }
.discover-search input { min-width: 0; flex: 1; height: 44px; color: inherit; background: transparent; outline: none; font: 500 14px/1.4 var(--show-font); }
.discover-search input::placeholder { color: #ffffffa3; }
.discover-search input::-webkit-search-cancel-button { display: none; }
.discover-search button { width: 44px; height: 44px; border-radius: 50%; color: white; font-size: 22px; line-height: 1; }
.discover-search button:hover { background: #ffffff20; }
.discover-message { display: flex; align-items: center; gap: 12px; min-height: 72px; color: var(--rs-text-2); }
.discover-more { display: flex; align-items: center; gap: 10px; min-height: 46px; margin: 22px auto 0; padding: 0 20px; border-radius: 99px; color: white; cursor: pointer; }
.discover-more span { transition: transform .25s; }
.discover-more:hover span { transform: translateY(3px); }
.discover-more:focus-visible, .discover-search button:focus-visible { outline: 2px solid white; outline-offset: 3px; }

.discover-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 32px var(--show-gap);
  margin-top: 32px;
}

/* Four cards read better as 2×2 than 3 + 1. */
.discover-grid.is-even {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

/* ---------------------------------------------------------------- Footer */
.home-footer {
  --signal-pad-top: 112px;
  padding-bottom: 56px;
}

.home-footer p {
  margin: 0;
  padding-top: 8px;
  color: var(--rs-text-2);
  font-size: 13px;
  line-height: 1.6;
}

.home-docs { display: inline-flex; align-items: center; min-height: 44px; color: var(--rs-text); font-size: 14px; }
.home-docs:hover { text-decoration: underline; }
@media (max-width: 1024px) {
  .discover-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .Litemora-home { --signal-gutter: 68px; }
}
@media (max-width: 720px) {
  .Litemora-home { --signal-inset: 12px; --signal-gutter: 44px; --show-radius: 20px; }
  .home-header { gap: 12px; padding: 16px; }
  .hero-title { gap: 8px; }
  .hero-title-badge { width: 40px; height: 44px; }
  .hero-title-word { font-size: 22px; }
  .hero-actions { gap: 10px; font-size: 14px; }
  .hero-actions a { min-width: 44px; }
  .door-module-section { scroll-margin-top: 76px; }
  .create { padding: 0 14px; }
  .auth-menu { width: min(280px, calc(100vw - 32px)); }
  .discover-tools { flex-direction: column; align-items: stretch; gap: 16px; }
  .discover-search { width: 100%; }
  .discover-grid, .discover-grid.is-even { grid-template-columns: minmax(0, 1fr); gap: 24px; margin-top: 22px; }
  .home-footer { --signal-pad-top: 80px; }
}
@media (max-width: 540px) {
  .home-header, .hero-actions { gap: 4px; }
  .hero-title-word { font-size: clamp(16px, 5vw, 22px); }
  .create { padding: 0 12px; }
  .browse span { position: absolute; clip-path: inset(50%); width: 1px; height: 1px; overflow: hidden; }
  .hero-actions .create svg { display: none; }
  .hero-actions .create { white-space: nowrap; }
  .hero-title-word { padding-top: 5px; }
}
@media (max-width: 380px) {
  .home-header { padding-inline: 10px; }
  .hero-title { gap: 4px; }
  .hero-title-badge { width: 32px; height: 44px; }
  .hero-title-icon { height: auto; border-radius: 9px; }
  .create { padding-inline: 9px; font-size: 13px; }
  .hero-actions .create:lang(en) { font-size: 12px; padding-inline: 6px; }
}
@media (prefers-reduced-motion: reduce) {
  .Litemora-home::before, .Litemora-home :deep(*), .Litemora-home :deep(*::before), .Litemora-home :deep(*::after) {
    transition-duration: 0s !important;
    animation: none !important;
  }
}
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
  .Litemora-home :deep(.frost) { background: #16171b; backdrop-filter: none; }
}
</style>
