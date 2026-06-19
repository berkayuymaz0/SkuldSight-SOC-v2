import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['.output/**', 'node_modules/**', 'coverage/**', '.wxt/**'],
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
