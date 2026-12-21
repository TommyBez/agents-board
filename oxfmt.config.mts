import { defineConfig } from 'oxfmt'
import ultracite from 'ultracite/oxfmt'

export default defineConfig({
  ...ultracite,
  ignorePatterns: [
    ...(ultracite.ignorePatterns ?? []),
    '.board/',
    '.eve/',
    '.verify/',
    '.agents/skills/',
    '.claude/skills/',
    'drizzle/',
    'next-env.d.ts',
    'skills-lock.json',
  ],
  printWidth: 140,
  semi: false,
  singleQuote: true,
})
