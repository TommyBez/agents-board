import { existsSync } from 'node:fs'

import { defineConfig } from 'drizzle-kit'

if (existsSync('.env.local')) {
  process.loadEnvFile('.env.local')
}

const { DATABASE_URL = '' } = process.env

export default defineConfig({
  dialect: 'postgresql',
  schema: './lib/db/schema.ts',
  out: './drizzle',
  ...(DATABASE_URL ? { dbCredentials: { url: DATABASE_URL } } : {}),
})
