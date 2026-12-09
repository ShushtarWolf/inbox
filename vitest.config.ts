import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '#shared': fileURLToPath(new URL('./shared', import.meta.url)),
    },
  },
  test: {
    include: [
      'shared/**/*.test.ts',
      'server/**/*.test.ts',
      'app/composables/*.test.ts',
      'app/utils/**/*.test.ts',
      'app/components/**/*.test.ts',
      'modules/**/*.test.ts',
    ],
    environment: 'node',
  },
})
