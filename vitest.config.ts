import { defineConfig } from 'vitest/config';
import { WxtVitest } from 'wxt/testing/vitest-plugin';

const wxtPlugins = await WxtVitest();

export default defineConfig({
  plugins: wxtPlugins,
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    coverage: {
      provider: 'v8',
      include: [
        'src/core/**/*.ts',
        'src/services/rate-limiter/**/*.ts',
        'src/services/integrations/vt/parse/**/*.ts',
        'src/services/scan/orchestrator.ts',
        'src/services/scan/compose.ts',
        'src/services/scan/fan-out.ts',
        'src/services/scan/policy.ts',
        'src/core/integrations/provider-error.ts',
        'src/shared/scan/presentation.ts',
        'src/shared/scan/peer-to-flat.ts',
        'src/shared/scan/peer-slot-read.ts',
        'src/shared/scan/peer-status.ts',
        'src/shared/scan/history-trim.ts',
        'src/shared/scan/port-session-reducer.ts',
        'src/shared/scan/finalize-pending-payload.ts',
        'src/shared/scan/batch-port-session.ts',
        'src/shared/scan/port-session.ts',
        'src/background/handlers/ports.ts',
        'src/services/scan/with-side-effects.ts',
        'src/shared/scan-events.ts',
        'src/services/scan-events.ts',
        'src/ui/options/dashboard/data/selectors.ts',
        'src/ui/options/dashboard/data/time-range.ts',
        'src/messaging/port-protocol.ts',
        'src/shared/integrations/catalog.ts',
      ],
      exclude: ['**/*.test.ts', '**/*.test.tsx', '**/index.ts', '**/types.ts'],
      thresholds: {
        'src/core/**': { lines: 40, functions: 40, statements: 40, branches: 35 },
        'src/services/rate-limiter/**': { lines: 70, functions: 65, statements: 70, branches: 60 },
        'src/services/integrations/vt/parse/stats.ts': {
          lines: 95,
          functions: 95,
          statements: 95,
          branches: 65,
        },
        'src/services/integrations/vt/parse/relationships.ts': {
          lines: 70,
          functions: 95,
          statements: 70,
          branches: 35,
        },
        'src/services/scan/orchestrator.ts': {
          lines: 50,
          functions: 60,
          statements: 50,
          branches: 45,
        },
        'src/shared/scan/port-session.ts': {
          lines: 40,
          functions: 40,
          statements: 40,
          branches: 30,
        },
        'src/background/handlers/ports.ts': {
          lines: 35,
          functions: 40,
          statements: 35,
          branches: 25,
        },
        'src/shared/integrations/catalog.ts': {
          lines: 50,
          functions: 50,
          statements: 50,
          branches: 40,
        },
        'src/services/scan/with-side-effects.ts': {
          lines: 40,
          functions: 40,
          statements: 40,
          branches: 30,
        },
        'src/services/scan/fan-out.ts': {
          lines: 65,
          functions: 55,
          statements: 65,
          branches: 55,
        },
        'src/shared/scan/finalize-pending-payload.ts': {
          lines: 80,
          functions: 70,
          statements: 80,
          branches: 70,
        },
        'src/shared/scan/peer-status.ts': {
          lines: 70,
          functions: 70,
          statements: 70,
          branches: 60,
        },
        'src/shared/scan/port-session-reducer.ts': {
          lines: 60,
          functions: 60,
          statements: 60,
          branches: 50,
        },
      },
    },
  },
});
