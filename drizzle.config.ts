import { existsSync } from 'node:fs'
import { defineConfig } from 'drizzle-kit'

// Locally DATABASE_URL comes from .env.local; on Vercel from the environment (Neon integration).
if (existsSync('.env.local')) process.loadEnvFile('.env.local')

export default defineConfig({
  dialect: 'postgresql',
  schema: './lib/db/schema.ts',
  out: './drizzle',
  dbCredentials: { url: process.env.DATABASE_URL! },
})
