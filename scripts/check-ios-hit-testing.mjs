#!/usr/bin/env node
/**
 * Guard against iOS Safari tap regressions (overflow clip, visualViewport overlays).
 * Run in CI before build.
 */
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const errors = []

function rg(pattern, paths, { ignoreComments = false } = {}) {
  try {
    const out = execSync(`rg -n "${pattern}" ${paths}`, { encoding: 'utf8' }).trim()
    if (!out) return []
    return out.split('\n').filter((line) => {
      if (!ignoreComments) return true
      const body = line.split(':').slice(2).join(':').trim()
      return body && !body.startsWith('/*') && !body.startsWith('*') && !body.startsWith('//')
    })
  } catch {
    return []
  }
}

for (const line of rg('overflow-x:\\s*clip|overflow-x-clip', 'app nuxt.config.ts')) {
  if (line.includes('overflow-x: hidden') || line.includes('incorrectly')) continue
  errors.push(`overflow-x clip (Safari hit-test bug): ${line}`)
}

for (const line of rg('vvTop|overlayStyle', 'app/components')) {
  errors.push(`visualViewport overlay positioning (use AppModal inset-0 only): ${line}`)
}

const css = readFileSync('app/assets/css/main.css', 'utf8')
if (!css.includes('iOS Safari input zoom guard')) {
  errors.push('main.css must include mobile iOS Safari input zoom guard (16px floor under sm)')
}
if (!css.includes('@media (max-width: 639px)') || !css.match(/max-width:\s*639px[\s\S]{0,400}font-size:\s*16px\s*!important/)) {
  errors.push('iOS input zoom guard must set font-size: 16px !important under max-width: 639px')
}

const requiredPointerNone = [
  '.canva-hero-media',
  '.canva-photo-hero-media',
  '.canva-photo-hero-wash',
  '.canva-club-gallery-media',
  '.canva-fav-card-media',
  '.canva-fav-card-wash',
  '.canva-venue-card img',
  '.canva-competition-card img',
  '.canva-court-card img',
  '.canva-club-more-map-frame',
]
for (const selector of requiredPointerNone) {
  const idx = css.indexOf(selector)
  if (idx === -1) {
    errors.push(`missing selector in main.css: ${selector}`)
    continue
  }
  const block = css.slice(idx, idx + 280)
  if (!block.includes('pointer-events-none')) {
    errors.push(`${selector} must include pointer-events-none (Safari tap barrier)`)
  }
}

if (!css.includes('.page-enter-active')) {
  errors.push('missing .page-enter-active in main.css')
} else {
  const enterIdx = css.indexOf('.page-enter-active')
  const enterBlock = css.slice(enterIdx, enterIdx + 400)
  if (!enterBlock.includes('pointer-events: none') && !enterBlock.includes('pointer-events-none')) {
    errors.push('page route transition must set pointer-events: none on .page-enter-active')
  }
}
if (!css.includes('.venus-modal-leave-active') || !css.includes('pointer-events: none !important')) {
  errors.push('modal transition must set pointer-events: none on .venus-modal-leave-active')
}
if (!css.includes('.venus-modal-enter-active')) {
  errors.push('missing .venus-modal-enter-active in main.css')
} else {
  const enterIdx = css.indexOf('.venus-modal-enter-active')
  const enterBlock = css.slice(enterIdx, enterIdx + 280)
  // Enter must keep the overlay hittable so taps cannot fall through to the page
  // during fade-in (leave still uses pointer-events: none — Safari ghost targets).
  if (!enterBlock.includes('pointer-events: auto') && !enterBlock.includes('pointer-events-auto')) {
    errors.push('modal transition must set pointer-events: auto on .venus-modal-enter-active (block fall-through)')
  }
}

/** Programmatic file pickers must not remain hittable on iOS Safari after the photo sheet returns. */
const filePickerComponents = [
  'app/components/AppImageUpload.vue',
  'app/components/AppImageGallery.vue',
  'app/components/owner/PhotoSlots.vue',
  'app/components/AuthFlowModal.vue',
  'app/pages/admin/withdrawals/index.vue',
]
for (const file of filePickerComponents) {
  const src = readFileSync(file, 'utf8')
  const chunks = src.split(/type=["']file["']/)
  for (let i = 1; i < chunks.length; i++) {
    const nearby = chunks[i].slice(0, 280)
    if (!nearby.includes('pointer-events-none')) {
      errors.push(`${file}: <input type="file"> must include pointer-events-none (opened via .click() only)`)
    }
  }
}

const modalBodyLockSrc = readFileSync('app/utils/modalBodyLock.ts', 'utf8')
if (!modalBodyLockSrc.includes('acquireModalBodyLock')) {
  errors.push('missing shared modal body lock helper (nested AppModal overflow)')
}
if (!modalBodyLockSrc.includes("position = 'fixed'") && !modalBodyLockSrc.includes('position: fixed')) {
  errors.push('modalBodyLock must pin body with position:fixed (iOS Safari scroll chaining / IB-85)')
}
if (!modalBodyLockSrc.includes('scrollTo')) {
  errors.push('modalBodyLock must restore scroll position on release')
}
if (!modalBodyLockSrc.includes('data-app-modal-scroll-lock')) {
  errors.push('modalBodyLock must set data-app-modal-scroll-lock on html while open')
}
const appModal = readFileSync('app/components/AppModal.vue', 'utf8')
if (!appModal.includes('acquireModalBodyLock') || !appModal.includes('releaseModalBodyLock')) {
  errors.push('AppModal must use shared modalBodyLock for nested sheets')
}
if (!appModal.includes('app-modal-body-sheet overflow-visible')) {
  errors.push('AppModal sheet body must use overflow-visible (no dead nested .app-modal-body scroller)')
}
if (appModal.includes('canva-sheet-dialog') && /\boverflow-hidden\b/.test(
  appModal.split('canva-sheet-dialog')[1]?.split("'")[0] ?? '',
)) {
  errors.push('AppModal canva-sheet-dialog must not use overflow-hidden utility (beats IB-82/IB-85 CSS; use main.css)')
}
// Overlay root must dismiss on click — the flex-1 centering shell sits above the
// backdrop and used to swallow taps (club slots dead after تایید و ادامه).
// Dismiss must be gated (onOverlayClick / dismissArmed) so the opening click
// cannot instantly close the sheet. Prefer pointer-lifecycle + backdrop gesture
// gate over timer-only (Chrome/Firefox/WebKit all hit this race).
if (!appModal.includes('data-app-modal-overlay') || !appModal.includes('onOverlayClick')) {
  errors.push('AppModal overlay root must @click="onOverlayClick" (backdrop under flex shell is not hittable)')
}
if (!appModal.includes('dismissArmed')) {
  errors.push('AppModal must gate backdrop dismiss with dismissArmed (open-click race)')
}
if (!appModal.includes('backdropGestureActive') || !appModal.includes('onOverlayPointerDown')) {
  errors.push('AppModal must require backdrop pointerdown before dismiss (synthetic open-click race)')
}
if (!appModal.includes('!dismissArmed.value') && !appModal.includes('if (!dismissArmed.value)')) {
  errors.push('AppModal must ignore backdrop pointerdown before dismissArmed (pre-arm open-click race)')
}
if (appModal.includes('requestAnimationFrame(() => {\n    requestAnimationFrame(tryArm)\n  })') && appModal.includes('Soft arm after paint')) {
  errors.push('AppModal must not soft-arm dismiss on next paint (reopens open→instant-close race)')
}
if (!appModal.includes('scheduleDismissArm') && !appModal.includes('pointerup')) {
  errors.push('AppModal must arm dismiss after opening pointer lifecycle (not timer-only)')
}
if (!appModal.includes('@click.stop')) {
  errors.push('AppModal dialog must @click.stop so content taps do not dismiss')
}
if (!appModal.includes('@pointerdown.stop')) {
  errors.push('AppModal dialog must @pointerdown.stop so dialog presses do not count as backdrop')
}
const clubSlugPage = readFileSync('app/pages/clubs/[slug].vue', 'utf8')
if (clubSlugPage.includes('if (focusedCourtId.value !== courtId)')) {
  errors.push('clubs/[slug] toggleCourt must not use focus-first deselect (one click must toggle off)')
}
if (clubSlugPage.includes('if (focusedCourtId.value === courtId) return true')) {
  errors.push('clubs/[slug] isCourtChipActive must not treat focus-only as selected')
}
if (!clubSlugPage.includes('requestAnimationFrame') || !clubSlugPage.includes('confirmOpen.value = true')) {
  errors.push('clubs/[slug] openConfirmSheet must defer confirmOpen past the opening gesture')
}
if (clubSlugPage.includes('deepLinkSlotsPending') && !clubSlugPage.includes('openConfirmSheet()')) {
  errors.push('clubs/[slug] deep-link/rebook handoff must open confirm via openConfirmSheet (court audience gate)')
}
// --app-vv-height must never publish 0 (collapses canva-sheet-dialog max-height).
if (!appModal.includes('Math.max(1') && !appModal.includes('Math.max(1,')) {
  errors.push('AppModal syncVisualViewport must floor --app-vv-height to >= 1')
}
const cropSheet = readFileSync('app/components/AppAvatarCropSheet.vue', 'utf8')
if (!cropSheet.includes('releasePointerCapture')) {
  errors.push('AppAvatarCropSheet must releasePointerCapture (Safari tap dead-zone after crop)')
}

const accountDrawer = readFileSync('app/components/OwnerAccountDrawer.vue', 'utf8')
if (!accountDrawer.includes('acquireModalBodyLock') || !accountDrawer.includes('releaseModalBodyLock')) {
  errors.push('OwnerAccountDrawer must use shared modalBodyLock')
}
if (!accountDrawer.includes('name="venus-modal"') && !accountDrawer.includes("name='venus-modal'")) {
  errors.push('OwnerAccountDrawer must use venus-modal Transition (leave pointer-events:none)')
}
if (!accountDrawer.includes('canva-account-drawer-overlay') || !accountDrawer.includes('fixed inset-0')) {
  // overlay class is in CSS; ensure component still uses the overlay class
  if (!accountDrawer.includes('canva-account-drawer-overlay')) {
    errors.push('OwnerAccountDrawer must keep canva-account-drawer-overlay (fixed inset-0)')
  }
}
if (!accountDrawer.includes('@pointerdown.stop')) {
  errors.push('OwnerAccountDrawer panel must @pointerdown.stop so menu presses do not count as backdrop')
}
if (/async function handleLogout\(\)[\s\S]*emit\(['"]close['"]\)[\s\S]*await logout/.test(accountDrawer)) {
  errors.push('OwnerAccountDrawer handleLogout must await logout before emit(close)')
}
if (accountDrawer.includes("addEventListener('scroll', onViewportChange, true)")
  || accountDrawer.includes('addEventListener("scroll", onViewportChange, true)')) {
  errors.push('OwnerAccountDrawer must not use capture-phase window scroll (repositions panel on in-drawer scroll / iOS taps)')
}
if (!accountDrawer.includes('visualViewport') || !accountDrawer.includes('detachViewportListeners')) {
  errors.push('OwnerAccountDrawer must reposition via visualViewport listeners only while open')
}
if (!accountDrawer.includes('data-account-drawer-club')) {
  errors.push('OwnerAccountDrawer club row must be data-account-drawer-club (settings link or club select)')
}

const bottomNav = readFileSync('app/components/AppBottomNav.vue', 'utf8')
if (!bottomNav.includes('scrollLayout') || !bottomNav.includes('touch-pan-x')) {
  errors.push('AppBottomNav scroll mode must enable touch-pan-x for iOS horizontal pan')
}
if (!bottomNav.includes('min-w-[5.25rem]') || bottomNav.includes('max-w-[5.5rem]')) {
  errors.push('AppBottomNav scroll tabs need min-w floor without max-w cap (five FA tabs must overflow ~390px)')
}
if (!bottomNav.includes('inline-flex w-max')) {
  errors.push('AppBottomNav scroll row must use inline-flex w-max so content width exceeds the viewport')
}

const dashboardShell = readFileSync('app/components/DashboardShell.vue', 'utf8')
if (!dashboardShell.includes('data-dashboard-nav-overlay')) {
  errors.push('DashboardShell mobile nav backdrop must use data-dashboard-nav-overlay')
}
if (!dashboardShell.includes('name="venus-modal"') && !dashboardShell.includes("name='venus-modal'")) {
  errors.push('DashboardShell nav backdrop must use venus-modal Transition')
}
if (!dashboardShell.includes('acquireModalBodyLock')) {
  errors.push('DashboardShell must use shared modalBodyLock for nav overlay')
}

// Owner heroes show the club's own cover; a fixed stock photo put a gym on the IUST tennis dashboard.
for (const line of rg("(src=|HeroImage = )[\\\"']/hero/", 'app/pages/owner')) {
  errors.push(`owner hero must use club.image (stock /hero/ only as || fallback): ${line}`)
}

if (errors.length) {
  console.error('[check:ios-hit-testing] FAILED\n')
  for (const err of errors) console.error(`  • ${err}`)
  process.exit(1)
}

console.log('[check:ios-hit-testing] OK')
