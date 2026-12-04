#!/usr/bin/env node
/**
 * Ensure every AppIcon / nav icon name has a SoT SVG or is in the Material subset list.
 * Prevents user-visible raw ligatures like "speed" next to nav labels.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const listFile = join(root, 'public', 'fonts', 'material-symbols-rounded-subset.icons.txt')
const sotFile = join(root, 'app', 'utils', 'sotIcons.ts')

const SCAN_ROOTS = ['app', 'modules']
const SCAN_EXTS = new Set(['.vue', '.ts', '.js', '.mjs'])
const DENY = new Set(['enamad', 'page', 'product_schedule', 'website', 'padel', 'tennis', 'icon', 'name', ''])

function walk(dir, files = []) {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === '.output' || ent.name === 'dist') continue
    const p = join(dir, ent.name)
    if (ent.isDirectory()) walk(p, files)
    else if (SCAN_EXTS.has(extname(ent.name))) files.push(p)
  }
  return files
}

function collectIconNames() {
  const names = new Set()
  const patterns = [
    /AppIcon[^>]*\bname=["']([a-z][a-z0-9_]*)["']/g,
    /\bname=["']([a-z][a-z0-9_]*)["'][^>]*\bAppIcon/g,
    /\bicon:\s*['"`]([a-z][a-z0-9_]*)['"`]/g,
    /\bicon=["']([a-z][a-z0-9_]*)["']/g,
  ]

  for (const r of SCAN_ROOTS) {
    const base = join(root, r)
    for (const file of walk(base)) {
      const text = readFileSync(file, 'utf8')
      if (!text.includes('AppIcon') && !/\bicon\s*[:=]/.test(text)) continue
      for (const re of patterns) {
        re.lastIndex = 0
        let m
        while ((m = re.exec(text))) {
          if (!DENY.has(m[1])) names.add(m[1])
        }
      }
      for (const m of text.matchAll(/\?\s*['"]([a-z][a-z0-9_]*)['"]\s*:\s*['"]([a-z][a-z0-9_]*)['"]/g)) {
        if (m[1].includes('_') || m[2].includes('_') || m[1] === 'sms' || m[2] === 'sms') {
          names.add(m[1])
          names.add(m[2])
        }
      }
      for (const m of text.matchAll(/\|\|\s*['"]([a-z][a-z0-9_]*)['"]/g)) {
        if (['circle', 'inbox'].includes(m[1])) names.add(m[1])
      }
    }
  }

  return [...names].filter((n) => /^[a-z][a-z0-9_]*$/.test(n)).sort()
}

function loadSotKeys() {
  const text = readFileSync(sotFile, 'utf8')
  const prefix = 'export const SOT_ICONS: Record<string, { m?: string; p?: string; f?: boolean }> = '
  const start = text.indexOf(prefix)
  if (start < 0) throw new Error('Could not parse sotIcons.ts')
  const jsonStart = start + prefix.length
  const jsonEnd = text.lastIndexOf('}')
  const obj = JSON.parse(text.slice(jsonStart, jsonEnd + 1))
  return new Set(Object.keys(obj))
}

const used = collectIconNames()
const sot = loadSotKeys()
const subset = new Set(
  readFileSync(listFile, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean),
)

const missing = used.filter((name) => !sot.has(name) && !subset.has(name))
if (missing.length) {
  console.error('App icons missing SoT SVG and Material subset glyph:\n')
  for (const name of missing) console.error(`  - ${name}`)
  console.error('\nAdd to app/utils/sotIcons.ts and/or run npm run fonts:icons')
  process.exit(1)
}

console.log(`check-app-icons: ok (${used.length} names, subset ${subset.size}, sot ${sot.size})`)