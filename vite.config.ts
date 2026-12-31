import type { ConfigEnv } from 'vite'
import { defineConfig } from '@octohash/vite-config'

export default (env: ConfigEnv) => defineConfig({
  vite: { base: './', build: { target: 'es2022' } },
  vue: {
    // Let Vite track the JSON files directly during development. The precompiler's
    // virtual modules can retain stale messages after a locale file changes.
    i18n: env.command === 'build',
    pages: false,
  },
})(env)
