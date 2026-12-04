# Open match (هم‌بازی)

## Pilot defaults (1-club)

| Env | Default | Notes |
| --- | --- | --- |
| `OPEN_MATCH_ENABLED` / `NUXT_PUBLIC_OPEN_MATCH_ENABLED` | off | Master gate |
| `OPEN_MATCH_SPLIT_ENABLED` / `NUXT_PUBLIC_OPEN_MATCH_SPLIT_ENABLED` | off until ops sets it | When **on**, create defaults to `SPLIT_ONLINE` (دنگ); host + joiners each pay a fixed `maxPlayers` share; `minPlayers` is forced to `maxPlayers` |
| `OPEN_MATCH_CLUB_ALLOWLIST` | empty = all clubs | Production pilot: `iust-tennis` (`PILOT_CLUB_SLUG`) |

## Fill cutoff

| Mode | Default cutoff before slot start | Auto-expire |
| --- | --- | --- |
| **HOST_PAYS** | **60 minutes** (fixed) | No — browse/join hide after cutoff |
| **SPLIT_ONLINE** | **1440 minutes** (24h), env override, floor 60 | Yes — `POST /api/admin/open-matches/expire-unfilled` (money-jobs cron) |

Env for split window: `OPEN_MATCH_FILL_CUTOFF_MINUTES` / `NUXT_PUBLIC_OPEN_MATCH_FILL_CUTOFF_MINUTES`.

Implementation: `shared/openMatch.ts` → `openMatchFillCutoffMinutes`, `openMatchFillCutoffMinutesForMode`, `computeOpenMatchFillCutoffAt(slotDate, startTime, paymentMode)`.

## Creating a split match inside the window

If the slot starts in less than the fill-cutoff window (default &lt; 24h), `fillCutoffAt` is already in the past. Creating **SPLIT_ONLINE** is rejected with `OPEN_MATCH_SLOT_TOO_CLOSE_FOR_SPLIT` (HTTP 409) so the match is not created and instantly expired/hidden.

**HOST_PAYS** is not blocked by the create guard (no auto-expire job). Browse still hides matches with `fillCutoffAt` in the past (60m for host-pays).

## Join

Join is blocked after `fillCutoffAt` with `OPEN_MATCH_CUTOFF_PASSED`. Capacity is re-checked inside the join transaction.

## Club allowlist (production pilot)

| Env | Behaviour |
| --- | --- |
| `OPEN_MATCH_CLUB_ALLOWLIST` / `NUXT_PUBLIC_OPEN_MATCH_CLUB_ALLOWLIST` | Comma-separated **club slugs** and/or **club ids**. |
| Empty / unset | All clubs (when open match is enabled). |
| Non-empty | Create, list, join, detail, checkout, and mutations only for allowlisted clubs (404 otherwise). Athlete nav shows only if at least one **ACTIVE** club matches. |

Example allowlist entry: **`iust-tennis`**. Live pilot slug: `PILOT_CLUB_SLUG` in `shared/pilotClub.ts` (دانشگاه علم و صنعت).

`GET /api/open-matches/gate` exposes `athleteNavVisible` for the client shell (fail closed on fetch error). Athlete nav does **not** treat an empty client allowlist as “all clubs”.

### Liara env (no full deploy)

GitHub Actions → **Set open-match pilot** (`.github/workflows/set-open-match-pilot.yml`):

- **set** — requires non-empty `allowlist`; sets enable + allowlist + `OPEN_MATCH_SPLIT_ENABLED` (workflow input `split_enabled`, default **true**), then restarts.
- **unset** — removes enable, split, and allowlist env vars (rollback).

Uses `LIARA_API_TOKEN`. Runtime sync: `server/plugins/public-runtime-env.ts` mirrors allowlist + flags into `runtimeConfig.public` on each request.

### SPLIT_ONLINE money rules

- Host gets seat 0 share + `purpose=open_match` payment on create; UI starts checkout (or «پرداخت سهم من» on detail).
- Joiners get the next seat share inside the join transaction; unpaid join → checkout.
- `maybeConfirmOpenMatch` requires **every** JOINED share PAID and `paidSum === slotTotalPrice` (full roster).
- Club settlement runs **once on confirm** (`settleOpenMatchOnConfirm`): booking-linked settlement payment for `slotTotalPrice`. Per-share `open_match` payments do not credit the club on their own PAID.
- Open-match court bookings are **exempt** from the 15-minute online soft-hold sweep; cancel / expire-unfilled frees the slot.
- Leave/cancel abandons unpaid share payments (`FAILED`) and releases any split-wallet debit; PAID shares refund to wallet.
- Abandoned `PENDING_ONLINE` → `FAILED` via expire-pending releases the seat (`LEFT`).
- Unfilled after `fillCutoffAt` → `expire-unfilled` (money-jobs cron).
