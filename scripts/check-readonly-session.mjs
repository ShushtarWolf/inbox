#!/usr/bin/env node
/** Fail CI if server code calls h3/nuxt-auth-utils getUserSession (minting) instead of safe reads. */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(import.meta.dirname, '..')
const SERVER = join(ROOT, 'server')

const ALLOW_FILES = new Set([
  'server/utils/getUserSession.ts',
  'server/utils/userSession.ts',
])

const FORBIDDEN = /\bgetUserSession\s*\(/

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    const rel = path.slice(ROOT.length + 1)
    if (statSync(path).isDirectory()) {
      if (name === 'node_modules') continue
      walk(path, out)
      continue
    }
    if (!/\.(ts|js|mjs)$/.test(name)) continue
    out.push(rel)
  }
  return out
}

const offenders = []
for (const rel of walk(SERVER)) {
  if (ALLOW_FILES.has(rel)) continue
  const text = readFileSync(join(ROOT, rel), 'utf8')
  if (FORBIDDEN.test(text)) offenders.push(rel)
}

if (offenders.length) {
  console.error('[check-readonly-session] Use readUserSessionSafe instead of getUserSession in:')
  for (const f of offenders) console.error(`  - ${f}`)
  process.exit(1)
}
console.log('[check-readonly-session] OK')