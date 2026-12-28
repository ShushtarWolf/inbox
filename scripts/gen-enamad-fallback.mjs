#!/usr/bin/env node
/**
 * Renders public/enamad/fallback-badge.png (128×128 → displayed at 64 CSS px).
 * Run: node scripts/gen-enamad-fallback.mjs
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'public/enamad/fallback-badge.png')
const fontPath = join(
  root,
  'node_modules/@fontsource-variable/vazirmatn/files/vazirmatn-arabic-wght-normal.woff2',
)
const fontUrl = `file://${fontPath}`

const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128" role="img" aria-label="نماد اعتماد الکترونیکی">
  <defs>
    <linearGradient id="card" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#f4efe9"/>
    </linearGradient>
    <linearGradient id="seal" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#e8f1fb"/>
      <stop offset="100%" stop-color="#d4e4f7"/>
    </linearGradient>
  </defs>
  <rect width="128" height="128" fill="url(#card)"/>
  <rect x="5" y="5" width="118" height="118" fill="none" stroke="#2c2c2a" stroke-opacity="0.14" stroke-width="1"/>
  <rect x="8" y="8" width="112" height="112" fill="#ffffff" stroke="#1e4d8c" stroke-width="1.5"/>
  <rect x="8" y="8" width="112" height="10" fill="#c41e1e"/>
  <circle cx="64" cy="46" r="24" fill="url(#seal)" stroke="#2563eb" stroke-width="2"/>
  <circle cx="64" cy="46" r="16" fill="#ffffff" stroke="#2563eb" stroke-width="1.25"/>
  <text x="64" y="52" text-anchor="middle" font-family="Vazirmatn, sans-serif" font-size="20" font-weight="700" fill="#1e4d8c">e</text>
  <text x="64" y="88" text-anchor="middle" font-family="Vazirmatn, sans-serif" font-size="13" font-weight="600" fill="#2c2c2a">نماد اعتماد</text>
  <text x="64" y="104" text-anchor="middle" font-family="Vazirmatn, sans-serif" font-size="11" font-weight="500" fill="#6b6b67">الکترونیکی</text>
</svg>
`.trim()

const html = `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8"/>
<style>
@font-face {
  font-family: 'Vazirmatn';
  src: url('${fontUrl}') format('woff2');
  font-weight: 100 900;
  font-style: normal;
  font-display: block;
}
html, body { margin: 0; padding: 0; background: #6b6b67; }
.wrap { width: 128px; height: 128px; }
</style>
</head>
<body>
<div class="wrap">${svg}</div>
</body>
</html>`

mkdirSync(dirname(out), { recursive: true })

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 128, height: 128 } })
  await page.setContent(html, { waitUntil: 'networkidle' })
  await page.locator('svg text').first().waitFor({ state: 'visible' })
  await page.screenshot({
    path: out,
    clip: { x: 0, y: 0, width: 128, height: 128 },
    omitBackground: false,
  })
  console.log('wrote', out)
}
finally {
  await browser.close()
}