import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { parseArgs } from 'node:util'

import { closeAll } from '../lib/testing/cleanup.mjs'
import { isLoopback, localEnvironment } from '../lib/testing/environment.mjs'
import { localResend } from '../lib/testing/resend.mjs'
import { serveBoard } from '../lib/testing/serve.mjs'

const { BOARD_URL = '', PORT = '3000', EMULATE_PORT = '4008' } = process.env
if (BOARD_URL && !isLoopback(new URL(BOARD_URL).hostname)) {
  throw new Error('Use a local BOARD_URL or leave it unset when running with Emulate.')
}

const { values } = parseArgs({ options: { port: { type: 'string', short: 'p' } }, strict: false })
const port = values.port ?? PORT
const origin = `http://localhost:${port}`
const mail = await localResend({ port: Number(EMULATE_PORT) })
const cleanup = [mail.close]
try {
  const env = { ...process.env, ...localEnvironment({ origin, mail: mail.env }), PORT: port }
  env.BOARD_URL = BOARD_URL || (await serveBoard('.board/shared', Number(port), { env, cleanup, debug: true }))
  console.log(`Emulate · Resend inbox  ${mail.env.RESEND_BASE_URL}/inbox`)
  const args = ['dev', ...process.argv.slice(2), '--hostname', '127.0.0.1']
  const next = spawn('next', args, { env, stdio: 'inherit' })
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      next.kill(signal)
    })
  }
  const [code] = await once(next, 'exit')
  process.exitCode = code ?? 1
} finally {
  await closeAll(cleanup)
}
