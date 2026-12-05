import react from '@vitejs/plugin-react';
import { defineRepoVitestConfig } from '@rexezuge/tooling/vitest-repo';

/**
The unit suite, on the kit's single-file `projects` factory: the backend half
runs under `node`, the SPA half under jsdom. `test/web/**` is the SPA half's
shape (the factory's `WEB_INCLUDE`), and everything else in `test/` is
backend.

Coverage is one floor for the whole suite. The include globs name this
workspace's layout: the apps' `src` trees, the service worker (which has its
own tsconfig and would otherwise sit outside every source glob), the Pages
Functions at the repo root, and every package's `src`. The SPA's React
bootstrap is the one exclusion, because nothing in it behaves and so nothing
in it can be asserted.
*/
export default defineRepoVitestConfig({
  scope: '@pigeongram',
  root: new URL('.', import.meta.url).href,

  web: {
    plugins: [react()],
    setupFiles: ['./test/web/setup.ts'],
    serverDepsInline: ['node:zlib'],
  },

  coverageInclude: [
    'apps/api/src/**/*.ts',
    'apps/web/src/**/*.{ts,tsx}',
    'apps/web/sw/**/*.ts',
    'functions/**/*.ts',
    'packages/**/src/**/*.ts',
  ],

  coverageExclude: [
    'apps/web/src/main.tsx',
    // Registration glue; its rules live in routes.ts/media.ts/push.ts.
    'apps/web/sw/sw.ts',
    // Two lazy `import()`s of the sandbox's prebuilt bundles, which Vite's
    // local plugin generates and Vitest cannot resolve; the sandbox is
    // exercised through WidgetMedia instead.
    'apps/web/src/widget-loader.ts',
  ],

  // Per-module coverage floors: the single global 80% gate is replaced by
  // per-area floors that start at or below current coverage and ratchet
  // upward. A global safety net sits underneath so no area can silently
  // regress below it.
  thresholds: {
    // Global safety net, ratcheted to the suite's current coverage.
    lines: 95.4,
    statements: 92.8,
    branches: 87.4,
    functions: 92.6,

    // Pure validation / DTO layer.
    'packages/shared/src/**': {
      statements: 80,
      branches: 75,
      functions: 80,
      lines: 80,
    },

    // Security-critical session engine paths.
    'packages/backend-services/src/session/{engine,lifecycle,media,upload,media-routes,socket-hub}.ts': {
      statements: 85,
      branches: 75,
      functions: 85,
      lines: 85,
    },

    // Calls subsystem. Every call module lives at the session root and is
    // covered by `call*.ts`; there is no `calls/` directory to gate.
    'packages/backend-services/src/session/call*.ts': {
      statements: 80,
      branches: 75,
      functions: 85,
      lines: 80,
    },

    // Driver (gateway-level tests).
    'packages/backend-services/src/session/driver.ts': {
      statements: 95,
      branches: 88,
      functions: 95,
      lines: 95,
    },

    // Pure reducers in the SPA.
    'apps/web/src/state/**': {
      statements: 95,
      branches: 95,
      functions: 95,
      lines: 95,
    },

    // Hooks.
    'apps/web/src/use*.ts': {
      statements: 80,
      branches: 70,
      functions: 80,
      lines: 80,
    },

    // Components.
    'apps/web/src/components/**': {
      statements: 75,
      branches: 70,
      functions: 75,
      lines: 75,
    },

    // The glob groups above are aggregates: a module at 0% can hide inside a
    // passing group. An exact file path is a glob that matches one file, so
    // these entries gate that file's own coverage instead of an area average.
    //
    // (Vitest's `perFile` object form is a single set of minimums applied to
    // every file, not a per-path map; a map of paths there is silently
    // ignored, which is why these are top-level glob keys.)
    'apps/web/src/recorder-loader.ts': { lines: 100, functions: 100 },
    'apps/web/src/api/stickers.ts': { lines: 100, branches: 100, functions: 100 },
    'apps/web/src/calls/api.ts': { functions: 100 },
    'apps/web/src/useMessageEdit.ts': { lines: 95, branches: 85, functions: 80 },
    'apps/web/src/useDeletionReport.ts': { lines: 100, functions: 100 },
    'apps/web/src/components/CommandMenu.tsx': { lines: 60, functions: 60 },
    'packages/backend-services/src/session/stats.ts': { lines: 95, branches: 70, functions: 100 },
    'packages/backend-services/src/session/rpc-dialogs.ts': { lines: 85, branches: 85, functions: 65 },
    'packages/backend-services/src/session/container.ts': { lines: 90, branches: 100, functions: 85 },
    // Helper modules added with the shared codec, the LRU, the route table and
    // the SPA's small folds; each is small enough to hold at full line
    // coverage, so a new uncovered branch fails the gate.
    'packages/shared/src/bytes.ts': { lines: 95, branches: 100, functions: 100 },
    'packages/shared/src/lru.ts': { lines: 100, branches: 90, functions: 100 },
    'packages/shared/src/text.ts': { lines: 100, branches: 80, functions: 100 },
    'apps/web/src/url-segments.ts': { lines: 100, branches: 100, functions: 100 },
    'apps/web/src/message-sender.ts': { lines: 100, branches: 100, functions: 100 },
    'apps/web/src/useEditDraft.ts': { lines: 100, branches: 100, functions: 100 },
    'apps/web/src/components/useShellCache.ts': { lines: 100, branches: 100, functions: 100 },
    'packages/backend-services/src/session/routes.ts': { lines: 90, functions: 90 },
  },
});
