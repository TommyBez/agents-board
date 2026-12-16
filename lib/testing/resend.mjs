import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { createEmulator } from 'emulate'
import { Resend } from 'resend'

export async function localResend({ port = 0, allowlist } = {}) {
  const emulator = await createEmulator({
    service: 'resend',
    hostname: '127.0.0.1',
    port,
    seed: { resend: { allowlist } },
  })
  const { hostname, port: assigned } = new URL(emulator.url)
  if (!['localhost', '127.0.0.1'].includes(hostname) || !assigned || (port && Number(assigned) !== port)) {
    await emulator.close()
    throw new Error('Emulate must advertise its local Resend listener. Check EMULATE_BASE_URL and PORTLESS_URL.')
  }
  const url = `http://127.0.0.1:${assigned}`
  return {
    close: () => emulator.close(),
    env: { RESEND_BASE_URL: url, RESEND_API_KEY: 're_emulate', RESEND_DEBUG: 'false' },
  }
}

export async function mailbox(t, options) {
  const { env, close } = await localResend(options)
  t.after(close)
  const client = new Resend(env.RESEND_API_KEY, { baseUrl: env.RESEND_BASE_URL })
  const seen = new Set()

  async function messages() {
    const { data, error } = await client.emails.list()
    assert.ifError(error)
    return data.data
  }

  return {
    env,
    async count() {
      return (await messages()).length
    },
    async receive(email) {
      const deadline = Date.now() + 15_000
      while (Date.now() < deadline) {
        const match = (await messages()).find((message) => !seen.has(message.id) && message.to.includes(email))
        if (match) {
          const { data, error } = await client.emails.get(match.id)
          assert.ifError(error)
          seen.add(match.id)
          return data
        }
        await delay(50)
      }
      assert.fail('No email reached the local Emulate inbox for the expected recipient')
    },
  }
}
