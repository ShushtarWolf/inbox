/**
 * Owner-panel Playwright specs that CI runs on **both** phone and desktop projects.
 * Keep in sync with AGENTS.md § Owner panel E2E guard.
 */
export const OWNER_PANEL_DUAL_VIEWPORT_SPECS = [
  'owner-calendar-equipment-qty.spec.ts',
  'owner-calendar-mobile-toolbar.spec.ts',
  'owner-calendar-multi-select.spec.ts',
  'owner-calendar-covered-sibling-income.spec.ts',
  'owner-desk-pay-confirm.spec.ts',
  'owner-desk-sms-ib119.spec.ts',
  'owner-walk-in-keyboard-ib111.spec.ts',
  'owner-guest-sheet-keyboard-ib127.spec.ts',
  'owner-sheet-scroll.spec.ts',
  'owner-modal-hit-testing.spec.ts',
  'owner-coaches-affiliation.spec.ts',
  'owner-club-coach-package.spec.ts',
  'owner-student-tier-request-line.spec.ts',
  'owner-programs-list-tiers.spec.ts',
  'owner-discount-members-proof.spec.ts',
  'owner-bookings-history.spec.ts',
  'owner-bookings-cancel-source-ib132.spec.ts',
  'owner-cancelled-after-block.spec.ts',
  'owner-chat-inbox.spec.ts',
  'owner-season-multi-hour.spec.ts',
  'owner-season-reserve-layout-ib111.spec.ts',
  /** IB-88 — enable when block/guest autofill lands on main. */
  'owner-block-guest-autofill.spec.ts',
  'owner-unlisted-club.spec.ts',
  'ib118-manager-welcome-owner-panel.spec.ts',
  'owner-session-persistence-ib130.spec.ts',
] as const

export function ownerPanelSpecRegex() {
  return new RegExp(
    OWNER_PANEL_DUAL_VIEWPORT_SPECS.map((f) => f.replace('.', '\\.')).join('|'),
  )
}