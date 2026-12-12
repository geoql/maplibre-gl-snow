import { defineConfig } from 'vite-plus';

export default defineConfig({
  pack: {
    entry: ['src/index.ts'],
    format: ['esm'],
    platform: 'neutral',
    sourcemap: true,
    dts: true,
    deps: {
      neverBundle: ['maplibre-gl', 'three'],
    },
  },
  test: {
    environment: 'node',
    include: ['example/tests/**/*.test.ts', 'tests/unit/**/*.test.ts'],
  },
  lint: {
    plugins: ['typescript', 'import'],
    ignorePatterns: [
      'dist',
      'node_modules',
      'coverage',
      '*.config.ts',
      '**/.nuxt',
      '**/.output',
      '**/.wrangler',
    ],
    options: {
      typeAware: true,
      typeCheck: true,
    },
    rules: {
      'no-console': ['error', { allow: ['error', 'warn'] }],
      'no-debugger': 'error',
      eqeqeq: 'error',
      'no-var': 'error',
      'prefer-const': 'error',
      'typescript/no-explicit-any': 'warn',
      'typescript/no-unused-vars': 'error',
      'typescript/no-floating-promises': 'error',
      'typescript/no-unsafe-assignment': 'warn',
      'import/no-cycle': 'error',
      'import/no-duplicates': 'error',
    },
  },
  fmt: {
    printWidth: 80,
    semi: true,
    singleQuote: true,
    tabWidth: 2,
    trailingComma: 'all',
    bracketSpacing: true,
    arrowParens: 'always',
    endOfLine: 'lf',
    ignorePatterns: [
      'dist',
      'node_modules',
      'coverage',
      'pnpm-lock.yaml',
      '*.lock',
      'CHANGELOG.md',
      'jsr.json',
      '**/.nuxt',
      '**/.output',
      '**/.wrangler',
    ],
  },
});
