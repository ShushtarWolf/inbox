#!/usr/bin/env node
/**
 * Publish list-only clubs that are waiting on photo + cover (one-off ops, Dec 2025).
 *
 * TEMPORARY: uses sport-appropriate stock from public/demo/clubs/ until Eli supplies real club photos.
 * Replace images via admin ingest when production assets are ready.
 *
 * Usage:
 *   # Preview (no ingest, no DB writes — uses publish API dryRun + sourceUrl overrides)
 *   ADMIN_PROVISION_SECRET=… BASE_URL=https://inboxs.ir node scripts/publish-waiting-list-only-clubs.mjs --dry-run
 *
 *   # Apply on production (ingest photo+cover per club, then publish)
 *   ADMIN_PROVISION_SECRET=… BASE_URL=https://inboxs.ir node scripts/publish-waiting-list-only-clubs.mjs
 *
 *   # Multipart ingest from local demo files (e.g. dev against localhost)
 *   ADMIN_PROVISION_SECRET=… BASE_URL=http://127.0.0.1:3000 node scripts/publish-waiting-list-only-clubs.mjs --local-files
 *
 * Env: BASE_URL (default https://inboxs.ir), ADMIN_PROVISION_SECRET (or x-admin-secret via header only).
 */
import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadDotEnv, apiFetch } from './lib/smoke-helpers.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** @typedef {'tennis' | 'padel'} DemoSport */

/** Stock filenames under public/demo/clubs/ — not real club photography. */
export const DEMO_STOCK_FILE = {
  tennis: 'azadi-tennis.jpg',
  padel: 'padel-zone-tehran.jpg',
}

/**
 * Hamid one-off: 12 waiting list-only clubs (slug → demo sport for stock pick).
 * @type {Array<{ slug: string; sport: DemoSport }>}
 */
export const WAITING_LIST_ONLY_CLUBS = [
  { slug: '22-6e0b84', sport: 'tennis' },
  { slug: 'club-b91fa0', sport: 'tennis' },
  { slug: 'club-b1bc85', sport: 'tennis' },
  { slug: 'club-910c66', sport: 'tennis' },
  { slug: 'club-b61441', sport: 'tennis' },
  { slug: 'club-35d8ec', sport: 'tennis' },
  { slug: 'club-5cdd0d', sport: 'tennis' },
  { slug: 'club-d12d76', sport: 'tennis' },
  { slug: 'club-0382c5', sport: 'padel' },
  { slug: 'club-e7cff7', sport: 'padel' },
  { slug: 'club-c76be6', sport: 'padel' },
  { slug: 'club-41d445', sport: 'padel' },
]

loadDotEnv()

const base = (process.env.BASE_URL || 'https://inboxs.ir').replace(/\/$/, '')
const adminSecret = process.env.ADMIN_PROVISION_SECRET || ''
const dryRun = process.argv.includes('--dry-run')
const useLocalFiles = process.argv.includes('--local-files')

function adminHeaders(extra = {}) {
  return { 'x-admin-secret': adminSecret, ...extra }
}

function demoRelPath(sport) {
  return `/demo/clubs/${DEMO_STOCK_FILE[sport]}`
}

function demoAbsUrl(sport) {
  return `${base}${demoRelPath(sport)}`
}

function demoLocalPath(sport) {
  return join(repoRoot, 'public', 'demo', 'clubs', DEMO_STOCK_FILE[sport])
}

function assertEnv() {
  if (!adminSecret) {
    console.error('ADMIN_PROVISION_SECRET is required')
    process.exit(1)
  }
}

async function resolveClubBySlug(slug) {
  const { res, data } = await apiFetch(base, `/api/admin/clubs?q=${encodeURIComponent(slug)}`, {
    headers: adminHeaders(),
  })
  if (!res.ok) throw new Error(`admin/clubs?q=${slug} → ${res.status}`)
  const clubs = data?.clubs || []
  const exact = clubs.find((c) => c.slug === slug)
  if (exact) return exact
  throw new Error(`No club with exact slug "${slug}" (got ${clubs.length} partial matches)`)
}

async function ingestJson(clubId, role, sourceUrl) {
  const { res, data } = await apiFetch(base, '/api/admin/clubs/listings/ingest-image', {
    method: 'POST',
    headers: adminHeaders(),
    body: { clubId, role, sourceUrl },
  })
  if (!res.ok) {
    const msg = typeof data === 'object' && data?.message ? data.message : JSON.stringify(data)
    throw new Error(`ingest-image ${role} clubId=${clubId} → ${res.status}: ${msg}`)
  }
  return data
}

async function ingestMultipart(clubId, role, filePath) {
  const buf = readFileSync(filePath)
  const form = new FormData()
  form.append('clubId', clubId)
  form.append('role', role)
  form.append('file', new Blob([buf], { type: 'image/jpeg' }), basename(filePath))

  const res = await fetch(`${base}/api/admin/clubs/listings/ingest-image`, {
    method: 'POST',
    headers: { 'x-admin-secret': adminSecret },
    body: form,
  })
  const contentType = res.headers.get('content-type') || ''
  const data = contentType.includes('application/json') ? await res.json() : await res.text()
  if (!res.ok) {
    const msg = typeof data === 'object' && data?.message ? data.message : String(data)
    throw new Error(`ingest-image multipart ${role} clubId=${clubId} → ${res.status}: ${msg}`)
  }
  return data
}

async function ingestRole(clubId, role, sport) {
  if (useLocalFiles) {
    const path = demoLocalPath(sport)
    if (!existsSync(path)) throw new Error(`Missing local demo file: ${path}`)
    return ingestMultipart(clubId, role, path)
  }
  return ingestJson(clubId, role, demoAbsUrl(sport))
}

async function publishClubs(clubIds, clubsOverride, isDryRun) {
  const { res, data } = await apiFetch(base, '/api/admin/clubs/listings/publish', {
    method: 'POST',
    headers: adminHeaders(),
    body: {
      action: 'publish',
      clubIds,
      dryRun: isDryRun,
      ...(clubsOverride?.length ? { clubs: clubsOverride } : {}),
    },
  })
  if (!res.ok) {
    const msg = typeof data === 'object' && data?.message ? data.message : JSON.stringify(data)
    throw new Error(`publish → ${res.status}: ${msg}`)
  }
  return data
}

async function main() {
  assertEnv()
  console.log(`publish-waiting-list-only-clubs → ${base} dryRun=${dryRun} localFiles=${useLocalFiles}`)
  console.log(`clubs=${WAITING_LIST_ONLY_CLUBS.length} (TEMP demo stock until Eli photos)`)

  for (const { sport } of WAITING_LIST_ONLY_CLUBS) {
    const local = demoLocalPath(sport)
    if (!existsSync(local)) {
      throw new Error(`Stock file missing on disk: ${local}`)
    }
  }

  const resolved = []
  for (const entry of WAITING_LIST_ONLY_CLUBS) {
    const club = await resolveClubBySlug(entry.slug)
    if (!club.listOnly) {
      console.warn(`WARN ${entry.slug} is not listOnly — skipping`)
      continue
    }
    resolved.push({ ...entry, id: club.id, listOnlyPublished: club.listOnlyPublished })
    console.log(`resolved ${entry.slug} → id=${club.id} listOnlyPublished=${club.listOnlyPublished}`)
  }

  if (!resolved.length) {
    console.error('No clubs to process')
    process.exit(1)
  }

  const clubIds = resolved.map((r) => r.id)

  if (dryRun) {
    const overrides = resolved.map((r) => ({
      id: r.id,
      photoSourceUrl: demoAbsUrl(r.sport),
      coverSourceUrl: demoAbsUrl(r.sport),
    }))
    const result = await publishClubs(clubIds, overrides, true)
    console.log(JSON.stringify(result, null, 2))
    const rejected = result.rejected?.length || 0
    if (rejected) process.exit(2)
    return
  }

  for (const row of resolved) {
    const sourceLabel = useLocalFiles ? demoLocalPath(row.sport) : demoAbsUrl(row.sport)
    console.log(`ingest ${row.slug} (${row.id}) from ${sourceLabel}`)
    await ingestRole(row.id, 'photo', row.sport)
    await ingestRole(row.id, 'cover', row.sport)
  }

  const result = await publishClubs(clubIds, undefined, false)
  console.log(JSON.stringify(result, null, 2))
  const rejected = result.rejected?.length || 0
  const published = result.published?.length || 0
  if (rejected || published !== resolved.length) {
    process.exit(rejected ? 2 : 1)
  }
}

const isCli = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (isCli) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}