import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'

import { isLocalDatabase, isLoopback, localEnvironment } from '../lib/testing/environment.mjs'
import { localResend } from '../lib/testing/resend.mjs'

const { DATABASE_URL, BOARD_URL = '' } = process.env
if (!DATABASE_URL || !isLocalDatabase(DATABASE_URL)) {
  throw new Error('Use a local development DATABASE_URL with Emulate. Anyone with access to this inbox can read sign-in codes.')
}
if (BOARD_URL && !isLoopback(new URL(BOARD_URL).hostname)) {
  throw new Error('Use a local BOARD_URL or leave it unset when running with Emulate.')
}

const { PORT = '' } = process.env
const port = PORT === '' ? '3000' : PORT
const origin = `http://localhost:${port}`
const next = createRequire(import.meta.url).resolve('next/dist/bin/next')
const mail = await localResend({ port: Number(process.env.EMULATE_PORT ?? 4008) })
try {
  console.log(`Emulate · Resend inbox  ${mail.env.RESEND_BASE_URL}/inbox`)
  const server = spawn(process.execPath, [next, 'dev', '--hostname', '127.0.0.1', '--port', port], {
    stdio: 'inherit',
    env: { ...process.env, ...localEnvironment({ origin, mail: mail.env }), BOARD_URL },
  })
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      server.kill(signal)
    })
  }
  const [code] = await once(server, 'exit')
  process.exitCode = code ?? 0
} finally {
  await mail.close()
}
