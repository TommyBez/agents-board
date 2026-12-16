import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import pg from 'pg'
import { localResend } from '../lib/testing/resend.mjs'

const loopback = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])
const database = process.env.DATABASE_URL
const host = database && new pg.Client({ connectionString: database }).host
if (!host || (!loopback.has(host) && !host.startsWith('/'))) {
  throw new Error('Use a local development DATABASE_URL with Emulate. Anyone with access to this inbox can read sign-in codes.')
}
if (process.env.BOARD_URL && !loopback.has(new URL(process.env.BOARD_URL).hostname)) {
  throw new Error('Use a local BOARD_URL or leave it unset when running with Emulate.')
}

const port = process.env.PORT || '3000'
const origin = `http://localhost:${port}`
const next = createRequire(import.meta.url).resolve('next/dist/bin/next')
const mail = await localResend({ port: Number(process.env.EMULATE_PORT ?? 4008) })
try {
  console.log(`Emulate · Resend inbox  ${mail.env.RESEND_BASE_URL}/inbox`)
  const server = spawn(process.execPath, [next, 'dev', '--hostname', '127.0.0.1', '--port', port], {
    stdio: 'inherit',
    env: {
      ...process.env,
      ...mail.env,
      BETTER_AUTH_URL: origin,
      MCP_RESOURCE_URL: origin + '/api/mcp',
      VERCEL: '',
      VERCEL_OIDC_TOKEN: '',
      VERCEL_QUEUE_TOKEN: '',
      VERCEL_QUEUE_BASE_URL: '',
      BOARD_URL: process.env.BOARD_URL ?? '',
      BOARD_TOKEN: '',
      VERIFICATION_IP_RATE_LIMIT_ID: '',
      VERIFICATION_EMAIL_RATE_LIMIT_ID: '',
      INVITE_REQUEST_RATE_LIMIT_ID: '',
      ADMIN_ACCESS_RATE_LIMIT_ID: '',
    },
  })
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.kill(signal))
  const [code] = await once(server, 'exit')
  process.exitCode = code ?? 0
} finally {
  await mail.close()
}
