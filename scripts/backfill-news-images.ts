#!/usr/bin/env node
/**
 * Idempotent backfill of NewsArticle.imageUrl.
 * Only updates rows whose imageUrl is still NULL. Never deletes stories.
 *
 *   npm run db:backfill-news-images
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { backfillNewsImages } from '../server/utils/newsImageBackfill.ts'

function loadEnvFile(filePath: string) {
  if (!existsSync(filePath)) return
  for (const line of readFileSync(filePath, 'utf8').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"'))
      || (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    if (process.env[key] === undefined) process.env[key] = value
  }
}

loadEnvFile(resolve(process.cwd(), '.env'))

const result = await backfillNewsImages()
console.log(`[news-images] updated=${result.updated} unresolved=${result.skipped}`)
