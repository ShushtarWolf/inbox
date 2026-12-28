# HTML fidelity — GAPS v3 (2026-10-27)

Rules: visuals = `design-reference/sot/inbox-all-pages.html`; content and photos = live inboxs.ir. Branch shots use a local DB that mirrors live's public catalog (`scripts/local/mirror-live-catalog.mjs`, local dev only) and run with COMPETITIONS_ENABLED=true like live.
PDF: `design-reference/Inboxs-HTML-fidelity-3col-2026-10-27-v3.pdf` (BRANCH | SoT | LIVE).

| Page | Result | Notes |
|---|---|---|
| home | PASS | SoT `.rdisc` coupon (white ticket, perforations, notches, −4°, top 36%) with live text «۲۰٪»; hero copy 14.5/1.9 up to 560px; cream header. SoT's extra rails and coach row are demo content that live doesn't have. |
| clubs | PASS | The SoT coach card is not on live (pilotNoCoach). |
| club (iust-tennis) | PASS* | Court rows are now full width. *The OSM map iframe renders (checked on its own) but comes out blank in the full-page capture; this is a capture artifact. The "coaches of this club" block from live is missing because local has no linked coach (data). |
| about, pricing, terms, privacy, cancellation, complaints | PASS | |
| contact | PASS | |
| offline | PASS | The secondary button is the SoT outline style. |
| 404 | PASS | Live copy "404" kept. |
| forgot/reset-password, competitions | PASS | |
| login, register, choose-role, clubs/apply | ENV | Both live and the branch redirect these routes to home or the modal, so there is no page to shoot. The auth modal CSS was not changed. |
| athlete-* (home, bookings, profile, wallet, payments, notifications, support, favorites, competitions, m-athlete) | PASS (visual) | The live column can't be shot because live needs a login and we don't log into production. The local athlete has no bookings or transactions, so lists are empty states. |
| owner-* (calendar, finance, settings, crm, equipment, discount, support, staff) | PASS (visual) | Live needs a login. The calendar has no local bookings, so the SoT side booking panel isn't shown (data). |
| coach, admin, pay-link, confirm | ENV / SKIPPED | Not shot: these routes need a coach or admin role, or a payment write. |

## Product — public booking usability (2026-12-28)

| screen | region | change | status |
|--------|--------|--------|--------|
| clubs / home | search and recommendations | Name, city and date filters, removable filter chips, prices and free-session counts. | kept-product |
| club | booking and information | Compact weekly date selector with monthly calendar toggle, contact details near the title, formatted court rules, payment and cancellation information. | kept-product |
| club | list-only layout | Two-column desktop layout when there is no booking panel. | kept-product |
| home | club and coach cards | Dark text on a solid background below the photos for consistent readability. | kept-product |
| coaches / competitions | cards and empty states | Coach prices, sports and availability; explanatory empty states with next actions. | kept-product |

## Product — online booking filter (2026-12-28)

| screen | region | change | status |
|--------|--------|--------|--------|
| clubs / city-sport hubs | club list | Filter for clubs with online booking and a notice when the current results have none. | kept-product |

## Product — role chat (2026-12-21)

| screen | region | change | status |
|--------|--------|--------|--------|
| athlete / owner / coach | پیام‌ها | Booking-scoped 1:1 threads plus package group chat; in-app Notification deep link. Not in the HTML prototype. | kept-product |

## Product — online pay hold copy (2026-11-12)

| screen | region | change | status |
|--------|--------|--------|--------|
| athlete payments / bookings / confirm | hold expiry | Soft-hold **۱۵** min (prototype). Hold expiry stamps `failReason=online_hold_expired` and shows «مهلت پرداخت تمام شد» — not «پرداخت ناموفق» (bank decline). Confirm sheet + unpaid note mention the ۱۵‑min seat hold. | fixed (product) |

## Product — court audience (2026-10-28)

| screen | region | change | status |
|--------|--------|--------|--------|
| owner-settings / club | court audience | `Court.audience` (MIXED/MEN/WOMEN/FAMILY) + CourtForm segment + public tags/warn + book gate + opt-in SMS on save | fixed (product) |

## Product — owner finance clarity (2026-11-06)

| screen | region | change | status |
|--------|--------|--------|--------|
| owner-finance | unpaid chip | Label «بدهی وصول‌نشده» + hint; amount = all-open receivables (not take:50 / not today’s paid). | fixed (product) |
| owner-finance | hero | Snapp-style online wallet: withdrawable now + pending release + in-payout + statement. Cash desk separate (not a platform balance). Lifetime collected → report link. | fixed (product) |

## Product — owner finance session value (2026-11-02)

| screen | region | change | status |
|--------|--------|--------|--------|
| owner-finance / report | txn income | Season siblings keep درآمد `۰` (collected); optional muted «ارزش جلسه» from `sessionPrice` / slot list price for ops — not counted as money. Cash/IPG badges unchanged. | kept-product |
