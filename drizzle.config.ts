import { existsSync } from 'node:fs'
import { defineConfig } from 'drizzle-kit'

// Locally DATABASE_URL comes from .env.local; on Vercel from the environment (Neon integration).
if (existsSync('.env.local')) process.loadEnvFile('.env.local')

// `pnpm db:generate` writes a migration for each change to lib/db/schema.ts; `pnpm db:migrate` applies the
// pending ones, and `pnpm build` runs it first, so every deployment migrates its own database.
export default defineConfig({
  dialect: 'postgresql',
  schema: './lib/db/schema.ts',
  out: './drizzle',
  dbCredentials: { url: process.env.DATABASE_URL! },
})
