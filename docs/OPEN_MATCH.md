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
| **HOST_PAYS** | **60 minutes** (fixed) | Yes — same expire job cancels unfilled HOST_PAYS after cutoff (hold-exempt courts would otherwise stick) |
| **SPLIT_ONLINE** | **1440 minutes** (24h), env override, floor 60 | Yes — `POST /api/admin/open-matches/expire-unfilled` (money-jobs cron) |

Env for split window: `OPEN_MATCH_FILL_CUTOFF_MINUTES` / `NUXT_PUBLIC_OPEN_MATCH_FILL_CUTOFF_MINUTES`.

Implementation: `shared/openMatch.ts` → `openMatchFillCutoffMinutes`, `openMatchFillCutoffMinutesForMode`, `computeOpenMatchFillCutoffAt(slotDate, startTime, paymentMode)`.

## Creating a split match inside the window

If `fillCutoffAt` is already in the past at create time, create is rejected (HTTP 409):

| Mode | Status message |
| --- | --- |
| **SPLIT_ONLINE** | `OPEN_MATCH_SLOT_TOO_CLOSE_FOR_SPLIT` (default window 24h) |
| **HOST_PAYS** | `OPEN_MATCH_SLOT_TOO_CLOSE` (fixed 60m window) |

Browse/join also hide or block after `fillCutoffAt`. Both modes run through `expire-unfilled`: try confirm when the roster is full, otherwise cancel and free the court. SPLIT rows that are fully paid but failed club settle are kept for an idempotent settle retry (not cancelled).

## Join

Join is blocked after `fillCutoffAt` with `OPEN_MATCH_CUTOFF_PASSED`. Capacity is re-checked inside the join transaction.

Leave / host cancel are allowed only while status is `OPEN` or `FULL` and the slot has not started. `CONFIRMED` / `COMPLETED` / `CANCELLED` / `EXPIRED` (and after start) are blocked for athletes.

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
- `maybeConfirmOpenMatch` requires a full JOINED roster with every share PAID **and** `sum(PAID share amounts) === slotTotalPrice`. Mismatch defers confirm (no settle, no CONFIRMED). Club settle runs **before** status flips to `CONFIRMED` (no orphan confirmed-without-credit).
- Club settlement is idempotent (`open-match-settle:{matchId}`); per-share `open_match` payments do not credit the club on their own PAID. Money-jobs enqueue `SETTLE` only for the settlement row (`openMatchSettlement`), never athlete shares.
- Cancel while `OPEN`/`FULL` refunds PAID shares to wallet (no share settle/clawback — dual-rail skipped for deferred shares) and clawbacks **all** settlement payments (booking-linked or booking-free `open-match-settle:*`). `CONFIRMED`/`COMPLETED` cancel needs ops `allowConfirmedCancel`.
- Open-match court bookings are **exempt** from the 15-minute online soft-hold sweep; cancel / expire-unfilled frees the slot.
- Leave/cancel abandons unpaid share payments (`FAILED`) and releases any split-wallet debit; PAID shares refund to wallet.
- Abandoned `PENDING_ONLINE` → `FAILED` via expire-pending releases the seat (`LEFT`).
- Unfilled after `fillCutoffAt` → `expire-unfilled` (money-jobs cron) for **both** HOST_PAYS and SPLIT.
- Peer skill Elo applies only after every JOINED player has submitted ratings (once per match+user).
