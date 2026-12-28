#!/usr/bin/env node
/** Fail CI if Nuxt spa template drifts from `shared/initialSplashHtml.ts` (Docker SSR source). */
import { readFileSync } from 'node:fs'
import { getInboxInitialSplashHtml } from '../shared/initialSplashHtml.ts'

const appPath = new URL('../app/spa-loading-template.html', import.meta.url)
const app = readFileSync(appPath, 'utf8').trim()
const shared = getInboxInitialSplashHtml().trim()

if (app !== shared) {
  console.error('[check:initial-splash-html] app/spa-loading-template.html is out of sync with shared/initialSplashHtml.ts')
  console.error('Regenerate: node --import tsx -e "import { writeFileSync } from \'node:fs\'; import { getInboxInitialSplashHtml } from \'./shared/initialSplashHtml.ts\'; writeFileSync(\'app/spa-loading-template.html\', getInboxInitialSplashHtml())"')
  process.exit(1)
}

console.log('[check:initial-splash-html] ok')