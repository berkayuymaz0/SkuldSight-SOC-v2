import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['.output/**', 'node_modules/**', 'coverage/**', '.wxt/**'],
  },
  {
    files: ['src/ui/options/dashboard/**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
    },
  },
  {
    files: ['src/ui/**/*.{ts,tsx}'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
    },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/services', '@/services/*'],
              message: 'ui/ cannot import services/ — use messaging/ or shared/',
            },
            {
              group: ['@/background', '@/background/*'],
              message: 'ui/ cannot import background/',
            },
            {
              group: ['@/core/schemas', '@/core/schemas/*'],
              allowTypeImports: true,
              message:
                'ui/ cannot value-import @/core/schemas — use @/shared guards (type-only OK)',
            },
            {
              group: ['@/shared/scan/history-trim', '@/shared/scan/history-trim/*'],
              message:
                'Prefer @/shared/scan barrel — history-trim is internal (compat re-export)',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/content/**/*.{ts,tsx}'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
    },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/messaging', '@/messaging/*'],
              message: 'content/ cannot import @/messaging — use @/content/send-to-background',
            },
            {
              group: ['@/services', '@/services/*'],
              message: 'content/ cannot import services/',
            },
            {
              group: ['@/core/ioc', '@/core/ioc/*'],
              allowTypeImports: true,
              message:
                'content/ cannot value-import @/core/ioc — use @/shared/page-ioc (type-only from core/ioc OK)',
            },
            {
              group: ['@/core/schemas', '@/core/schemas/*'],
              allowTypeImports: true,
              message:
                'content/ cannot value-import @/core/schemas — use @/shared guards (type-only OK)',
            },
            {
              group: ['@/shared/scan/history-trim', '@/shared/scan/history-trim/*'],
              message:
                'Prefer @/shared/scan barrel — history-trim is internal (compat re-export)',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/core/**/*.{ts,tsx}'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
    },
    rules: {
      'no-restricted-globals': ['error', 'chrome', 'browser'],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/ui', '@/ui/*'],
              message: 'core/ cannot import ui/',
            },
            {
              group: ['@/services', '@/services/*'],
              message: 'core/ cannot import services/',
            },
            {
              group: ['@/background', '@/background/*'],
              message: 'core/ cannot import background/',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/services/**/*.{ts,tsx}'],
    ignores: ['src/services/scan/**'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
    },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/ui', '@/ui/*'],
              message: 'services/ cannot import ui/',
            },
            {
              group: ['@/content', '@/content/*'],
              message: 'services/ cannot import content/',
            },
            {
              group: [
                '@/services/scan/orchestrator',
                '@/services/scan/orchestrator/*',
                '@/services/scan/fan-out',
                '@/services/scan/fan-out/*',
                '@/services/scan/scan-cache',
                '@/services/scan/scan-cache/*',
              ],
              message:
                'Import from @/services/scan public API instead of deep orchestrator|fan-out|scan-cache',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/services/scan/**/*.{ts,tsx}'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
    },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/ui', '@/ui/*'],
              message: 'services/ cannot import ui/',
            },
            {
              group: ['@/content', '@/content/*'],
              message: 'services/ cannot import content/',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/background/**/*.{ts,tsx}'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
    },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/ui', '@/ui/*'],
              message: 'background/ cannot import ui/',
            },
            {
              group: [
                '@/services/scan/orchestrator',
                '@/services/scan/orchestrator/*',
                '@/services/scan/fan-out',
                '@/services/scan/fan-out/*',
                '@/services/scan/scan-cache',
                '@/services/scan/scan-cache/*',
              ],
              message:
                'Import from @/services/scan public API instead of deep orchestrator|fan-out|scan-cache',
            },
          ],
        },
      ],
    },
  },
  {
    // Tests may mock deep scan modules; keep ui ban only.
    files: ['src/background/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/ui', '@/ui/*'],
              message: 'background/ cannot import ui/',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/shared/**/*.{ts,tsx}'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
    },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/services', '@/services/*'],
              message: 'shared/ cannot import services/',
            },
            {
              group: ['@/ui', '@/ui/*'],
              message: 'shared/ cannot import ui/',
            },
            {
              group: ['@/messaging', '@/messaging/*'],
              message: 'shared/ cannot import messaging/ — use core/schemas for wire parse',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/messaging/**/*.{ts,tsx}'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
    },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/services', '@/services/*'],
              message: 'messaging/ cannot import services/',
            },
            {
              group: ['@/ui', '@/ui/*'],
              message: 'messaging/ cannot import ui/',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/entrypoints/**/*.{ts,tsx}'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
    },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/services', '@/services/*'],
              message: 'entrypoints/ cannot import services/ — use bootstrap modules',
            },
          ],
        },
      ],
    },
  },
);
