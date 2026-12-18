import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '#shared': fileURLToPath(new URL('./shared', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/api/**', 'tests/e2e/**', 'node_modules/**'],
    setupFiles: ['tests/preview-camera.setup.ts'],
    // Child-process tests sit near the 5s default when the suite shares the machine.
    testTimeout: 20_000,
  },
})
