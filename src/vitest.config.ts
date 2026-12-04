import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// vite 8 accepts oxc.tsconfig at runtime but omits it from OxcOptions (type
// level only, and 'vite' is not a direct dependency to import its types) —
// this typed hole passes the runtime option through unchanged.
const asTyped = <T>(value: unknown): T => value as T;

export default defineConfig({
  // server/** files sit next to nuxt-generated tsconfigs that extend
  // .nuxt/tsconfig.server.json (absent until `nuxt prepare`, which cannot run
  // on this CPU and does not run before tests in CI) — vite's oxc resolver
  // hard-fails on the missing file. TS transformation needs no tsconfig here.
  oxc: asTyped({ tsconfig: false }),
  resolve: {
    alias: {
      '#shared': fileURLToPath(new URL('./shared', import.meta.url)),
      '#server': fileURLToPath(new URL('./server', import.meta.url)),
      '#db': fileURLToPath(new URL('./server/database', import.meta.url)),
    },
  },
  test: {
    include: ['test/**/*.test.mjs'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      // vitest >= 4: files matched by `include` are always reported, even
      // when no test touched them (the old `all: true` is the default now)
      include: [
        'shared/utils/**/*.ts',
        'server/utils/awg-params.ts',
        'server/utils/awg.ts',
        'server/utils/cps.ts',
        'server/utils/qr.ts',
        'server/utils/amneziaQr.ts',
        'server/utils/rateLimit.ts',
        'server/utils/secret.ts',
        'server/utils/template.ts',
        'server/utils/blockMonitor.ts',
        'server/database/repositories/audit/service.ts',
        'server/database/repositories/traffic/service.ts',
      ],
      reporter: ['text-summary', 'text'],
      // ratchet: keep above current floors (measured 2026-12-02); raise, never
      // lower, when adding tests
      thresholds: { statements: 70, branches: 55, functions: 70, lines: 70 },
    },
  },
});
