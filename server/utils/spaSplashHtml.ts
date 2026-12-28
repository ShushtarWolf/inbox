import { readFileSync } from 'node:fs'
import { join } from 'node:path'

let cached: string | null = null

/** SSR shell fragment — same file as Nuxt `spaLoadingTemplate`. */
export function getSsrInitialSplashHtml(): string {
  if (cached) return cached
  cached = readFileSync(join(process.cwd(), 'app/spa-loading-template.html'), 'utf8')
  return cached
}