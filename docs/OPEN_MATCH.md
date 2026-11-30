# Open match (هم‌بازی)

## Fill cutoff (SPLIT_ONLINE)

Unfilled **split-online** matches are auto-cancelled when `fillCutoffAt` passes (admin/cron: `POST /api/admin/open-matches/expire-unfilled`).

| Setting | Default | Floor |
| --- | --- | --- |
| `OPEN_MATCH_FILL_CUTOFF_MINUTES` / `NUXT_PUBLIC_OPEN_MATCH_FILL_CUTOFF_MINUTES` | **1440** (24 hours before slot start) | **60** |

Implementation: `shared/openMatch.ts` → `openMatchFillCutoffMinutes`, `computeOpenMatchFillCutoffAt`.

## Creating a split match inside the window

If the slot starts in less than the fill-cutoff window (default &lt; 24h), `fillCutoffAt` is already in the past. Creating **SPLIT_ONLINE** is rejected with `OPEN_MATCH_SLOT_TOO_CLOSE_FOR_SPLIT` (HTTP 409) so the match is not created and instantly expired/hidden.

**HOST_PAYS** is not blocked by this guard (no auto-expire job), but browse still hides matches with `fillCutoffAt` in the past.

## Join

Join is blocked after `fillCutoffAt` with `OPEN_MATCH_CUTOFF_PASSED`.

## Club allowlist (production pilot)

| Env | Behaviour |
| --- | --- |
| `OPEN_MATCH_CLUB_ALLOWLIST` / `NUXT_PUBLIC_OPEN_MATCH_CLUB_ALLOWLIST` | Comma-separated **club slugs** and/or **club ids**. |
| Empty / unset | All clubs (when open match is enabled). |
| Non-empty | Create, list, join, detail, checkout, and mutations only for allowlisted clubs (404 otherwise). Athlete nav shows only if at least one **ACTIVE** club matches. |

Example allowlist entry: **`your-club-slug`** (comma-separated with club ids as needed). Live pilot slug: `PILOT_CLUB_SLUG` in `shared/pilotClub.ts` (دانشگاه علم و صنعت).

`GET /api/open-matches/gate` exposes `athleteNavVisible` for the client shell (fail closed on fetch error). Athlete nav does **not** treat an empty client allowlist as “all clubs”.

### Liara env (no full deploy)

GitHub Actions → **Set open-match pilot** (`.github/workflows/set-open-match-pilot.yml`):

- **set** — requires non-empty `allowlist` input; sets `OPEN_MATCH_ENABLED`, `NUXT_PUBLIC_OPEN_MATCH_ENABLED`, `OPEN_MATCH_CLUB_ALLOWLIST`, `NUXT_PUBLIC_OPEN_MATCH_CLUB_ALLOWLIST`, then restarts the app.
- **unset** — removes all four (rollback).

Uses `LIARA_API_TOKEN`. Runtime sync: `server/plugins/public-runtime-env.ts` mirrors allowlist + flags into `runtimeConfig.public` on each request.