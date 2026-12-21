import { defineConfig } from 'oxlint'
import core from 'ultracite/oxlint/core'
import next from 'ultracite/oxlint/next'
import react from 'ultracite/oxlint/react'

export default defineConfig({
  env: core.env,
  extends: [core, react, next],
  ignorePatterns: [...(core.ignorePatterns ?? []), '.board/', '.eve/', '.verify/', '.agents/skills/', '.claude/skills/', 'next-env.d.ts'],
  jsPlugins: ['./lint/t-board.mjs'],
  options: { respectEslintDisableDirectives: false, typeAware: true },
  overrides: [
    { files: ['**/*.test.mjs', 'tests/**/*.mjs'], rules: { 't-board/no-test-sql-fixtures': 'error' } },
    {
      files: ['**/*.test.mjs', 'lib/db/schema.ts', 'lib/testing/**', 'scripts/reset-database.cjs'],
      rules: { 't-board/no-raw-sql': 'off' },
    },
    { files: ['agent/tools/**'], rules: { 'unicorn/filename-case': 'off' } },
    { files: ['lib/mcp/attachments.ts'], rules: { 'unicorn/text-encoding-identifier-case': 'off' } },
  ],
  rules: {
    't-board/drizzle-enforce-where': 'error',
    't-board/no-comments': 'error',
    't-board/no-raw-sql': 'error',
    'typescript/no-floating-promises': ['error', { allowForKnownSafeCalls: [{ from: 'package', name: 'test', package: 'node:test' }] }],
  },
})
