import { defineConfig } from 'oxlint'
import core from 'ultracite/oxlint/core'
import drizzle from 'ultracite/oxlint/drizzle'
import next from 'ultracite/oxlint/next'
import react from 'ultracite/oxlint/react'

export default defineConfig({
  env: core.env,
  extends: [core, react, next, drizzle],
  ignorePatterns: [...(core.ignorePatterns ?? []), '.board/', '.eve/', '.agents/skills/', '.claude/skills/', 'next-env.d.ts'],
  jsPlugins: ['./lint/no-comments.mjs'],
  options: { respectEslintDisableDirectives: false },
  overrides: [
    { files: ['agent/tools/**'], rules: { 'unicorn/filename-case': 'off' } },
    { files: ['lib/mcp/attachments.ts'], rules: { 'unicorn/text-encoding-identifier-case': 'off' } },
  ],
  rules: { 't-board/no-comments': 'error' },
})
