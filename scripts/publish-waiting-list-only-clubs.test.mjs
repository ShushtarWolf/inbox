#!/usr/bin/env node
/**
 * Static checks for publish-waiting-list-only-clubs.mjs (no network).
 * Run: node --test scripts/publish-waiting-list-only-clubs.test.mjs
 */
import { existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  WAITING_LIST_ONLY_CLUBS,
  DEMO_STOCK_FILE,
} from './publish-waiting-list-only-clubs.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

test('waiting club list has 12 unique slugs', () => {
  assert.equal(WAITING_LIST_ONLY_CLUBS.length, 12)
  const slugs = WAITING_LIST_ONLY_CLUBS.map((c) => c.slug)
  assert.equal(new Set(slugs).size, slugs.length)
})

test('demo stock files exist for tennis and padel', () => {
  for (const sport of ['tennis', 'padel']) {
    const rel = join('public', 'demo', 'clubs', DEMO_STOCK_FILE[sport])
    const abs = join(repoRoot, rel)
    assert.ok(existsSync(abs), `missing ${abs}`)
  }
})

test('every waiting club uses tennis or padel stock', () => {
  for (const row of WAITING_LIST_ONLY_CLUBS) {
    assert.ok(row.sport === 'tennis' || row.sport === 'padel', row.slug)
    const file = join(repoRoot, 'public', 'demo', 'clubs', DEMO_STOCK_FILE[row.sport])
    assert.ok(existsSync(file), `${row.slug} → ${file}`)
  }
})