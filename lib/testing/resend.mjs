import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

import { createEmulator } from 'emulate'
import { Resend } from 'resend'

import { isLoopback } from './environment.mjs'

export const localResend = async ({ port = 0, allowlist } = {}) => {
  const emulator = await createEmulator({
    service: 'resend',
    hostname: '127.0.0.1',
    port,
    seed: { resend: { allowlist } },
  })
  const { hostname, port: assigned } = new URL(emulator.url)
  if (!isLoopback(hostname) || !assigned || (port && Number(assigned) !== port)) {
    await emulator.close()
    throw new Error('Emulate must advertise its local Resend listener. Check EMULATE_BASE_URL and PORTLESS_URL.')
  }
  const url = `http://127.0.0.1:${assigned}`
  return {
    close: async () => {
      await emulator.close()
    },
    env: { RESEND_BASE_URL: url, RESEND_API_KEY: 're_emulate', RESEND_DEBUG: 'false' },
  }
}

export const mailbox = async (t, options) => {
  const { SIGN_IN_CODE } = await import('../accounts/credentials.ts')
  const codeLine = new RegExp(`^([0-9]{${SIGN_IN_CODE.length}})$`, 'mu')
  const { env, close } = await localResend(options)
  t.after(close)
  const client = new Resend(env.RESEND_API_KEY, { baseUrl: env.RESEND_BASE_URL })
  const seen = new Set()

  const messages = async () => {
    const { data, error } = await client.emails.list()
    assert.ifError(error)
    return data.data
  }

  const unseenMessage = async (email, deadline) => {
    assert.ok(Date.now() < deadline, 'No email reached the local Emulate inbox for the expected recipient')
    const inbox = await messages()
    const match = inbox.find((message) => !seen.has(message.id) && message.to.includes(email))
    if (match) {
      return match
    }
    await delay(50)
    return await unseenMessage(email, deadline)
  }

  const receive = async (email) => {
    const { id } = await unseenMessage(email, Date.now() + 15_000)
    const { data, error } = await client.emails.get(id)
    assert.ifError(error)
    seen.add(id)
    return data
  }

  return {
    env,
    receive,
    async count() {
      const inbox = await messages()
      return inbox.length
    },
    async receiveCode(email) {
      const message = await receive(email)
      const code = message.text.match(codeLine)?.[1]
      assert.ok(code, 'The code must be a single copyable line of digits')
      assert.ok(message.html.includes(code) && !message.subject.includes(code))
      return code
    },
  }
}
