import { PNG } from 'pngjs'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'public/enamad/fallback-badge.png')
const w = 64
const h = 64
const png = new PNG({ width: w, height: h })

for (let y = 0; y < h; y++) {
  for (let x = 0; x < w; x++) {
    const i = (w * y + x) << 2
    png.data[i] = 244
    png.data[i + 1] = 239
    png.data[i + 2] = 233
    png.data[i + 3] = 255
    if (x < 2 || x >= w - 2 || y < 2 || y >= h - 2) {
      png.data[i] = 143
      png.data[i + 1] = 143
      png.data[i + 2] = 139
    }
    if (x >= 12 && x < 52 && y >= 20 && y < 44) {
      png.data[i] = 196
      png.data[i + 1] = 30
      png.data[i + 2] = 30
      png.data[i + 3] = 48
    }
  }
}

mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, PNG.sync.write(png))
console.log('wrote', out)