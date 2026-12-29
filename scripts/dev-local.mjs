import { isLocalDatabase, isLoopback, localEnvironment } from '../lib/testing/environment.mjs'
import { localResend } from '../lib/testing/resend.mjs'
import { runNext } from './next.mjs'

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
const mail = await localResend({ port: Number(process.env.EMULATE_PORT ?? 4008) })
try {
  console.log(`Emulate · Resend inbox  ${mail.env.RESEND_BASE_URL}/inbox`)
  await runNext('dev', ['--hostname', '127.0.0.1'], { ...process.env, ...localEnvironment({ origin, mail: mail.env }), BOARD_URL })
} finally {
  await mail.close()
}
