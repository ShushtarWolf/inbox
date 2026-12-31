# Agent instructions (inbox)

## Owner panel E2E guard (phone + desktop)

Owner-facing UI fixes must stay reachable and behaviorally correct on **both**:

- **Phone:** Playwright project `owner-panel-phone` (iPhone 13, WebKit in CI)
- **Desktop:** Playwright project `owner-panel-desktop` (Chromium, 1366×768)

### When you change owner panel UI

1. Fix the bug or add the feature so it works at both breakpoints (layout may differ; **feature parity** must not).
2. Add or extend a regression spec listed in `e2e/owner-panel-specs.ts`. That file is the manifest Playwright uses for the dual-viewport projects.
3. Prefer `e2e/helpers/owner-panel.ts` for login and phone-vs-desktop navigation (`openOwnerMoreSheet`, `gotoOwnerFinance`). Use `test.skip(isOwnerPanelDesktopProject(), …)` only when the assertion is truly phone-only (e.g. simulated iOS keyboard chrome).
4. Cross-viewport-only checks (e.g. comparing sidebar vs bottom nav in one run) belong in specs **outside** the manifest—today `owner-desktop-nav-parity.spec.ts` runs once on the default `chromium` project.

CI runs `npm run test:e2e:ci`, which executes all Playwright projects. Owner manifest specs run **twice** (phone + desktop); other specs run once on `chromium` or `webkit-mobile` as configured in `playwright.config.ts`.

### Regression ticket map

| Ticket | Spec file | Notes |
|--------|-----------|--------|
| IB-30 | — | Add to `owner-panel-specs.ts` when the spec lands |
| IB-56 | `owner-calendar-multi-select.spec.ts` | Multi-select + pinned selection bar |
| IB-59 | `owner-modal-hit-testing.spec.ts` | Drawer logout |
| IB-76 | `owner-calendar-mobile-toolbar.spec.ts` | Selection bar actions in viewport |
| IB-80 | — | Add to manifest when the spec lands |
| IB-81 | `owner-desk-pay-confirm.spec.ts` | Modal focus / overlay scroll (phone-heavy) |
| IB-82 / IB-89 | `owner-sheet-scroll.spec.ts` | Owner equipment sheet scroll |
| IB-88 | `owner-block-guest-autofill.spec.ts` | `test.fixme` until guest autofill merges |
| IB-98 | `student-verify-iust-card-label.spec.ts` | IUST student card upload label (phone + desktop via `student-verify-specs.ts`) |
| IB-101 | `owner-calendar-equipment-qty.spec.ts` | Owner calendar «رزرو فعلی» shows rental equipment quantity |
| IB-111 | `owner-season-reserve-layout-ib111.spec.ts` | Season reserve wizard mobile/desktop layout (header, delete, footer) |
| IB-111 | `owner-walk-in-keyboard-ib111.spec.ts` | Walk-in sheet keyboard layout + guest autocomplete dedupe |
| IB-114 | `owner-unlisted-club.spec.ts` | Admin-unlisted clubs never load owner panel / calendar |
| IB-117 | `brand-inboxs-ib117.spec.ts` | Public home hero Inboxs + header lockup; logo asset pinned to pre-#346 until design approves (mobile + desktop) |
| IB-119 | `owner-desk-sms-ib119.spec.ts`, `reserve.sms.test.ts` | Owner desk guest SMS: paid multi-hour one combined confirmation; unpaid multi-hour one pay-link SMS per hour |
| IB-120 | `ib-120-bottom-nav-stable.spec.ts` | Six-tab public bottom bar stable (390/360 + desktop top bar); tap home→clubs→athlete hub |
| IB-121 | `initial-splash-loader-ib121.spec.ts` | SSR initial ball-in-box splash on phone + desktop (`initial-splash-specs.ts`) |
| IB-122 | `public-ui-ib122-125.spec.ts` | Club social links: brand SVG icons + handle captions (no Material «link» ligature) |
| IB-123 | `public-ui-ib122-125.spec.ts` | Club «باز کردن نقشه»: OSM pin when lat/lng exist; Google Maps search (same query as embed) when not |
| IB-124 | `public-ui-ib122-125.spec.ts` | Footer Enamad badge via same-origin `/enamad/logo` proxy + official verify href; IB-124b screenshots bundled fallback in footer |
| IB-125 | `public-ui-ib122-125.spec.ts` | Phone header greeting without middle-dot separator before role |
| IB-126 | `initial-splash-failsafe-ib126.spec.ts` | Splash gone or non-blocking by 5s on `/`, `/clubs`, `/owner/calendar` + slow network (`initial-splash-specs.ts`) |
| IB-127 | `owner-guest-sheet-keyboard-ib127.spec.ts` | Owner guest reserve sheet: keyboard / viewport focus cycle does not strand booking UI (`owner-panel-specs.ts`) |
| IB-130 | `owner-session-persistence-ib130.spec.ts` | Owner login survives reload/new tab; logged-out `/api/auth/me` does not mint `inbox-session`; transient 502 / stray 401 does not force login redirect (phone + desktop) |
| — | `owner-discount-members-proof.spec.ts` | Approved members («تاییدشده‌ها») re-open student-card proof sheet |
| — | `owner-bookings-history.spec.ts` | Owner reservation history list, detail sheet, phone card above tab bar |
| — | `owner-chat-inbox.spec.ts` | Owner chat inbox from more sheet / desktop sidebar |
| — | `owner-club-coach-package.spec.ts` | Club coach by mobile, package picker, court + club profit + coach wage, optional unpaid seat |

## Deploy and data

See `.cursor/rules/` for Liara deploy, post-deploy DB backup, auto commit/push, and design locks.