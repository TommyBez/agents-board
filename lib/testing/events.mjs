import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'

import { Webhook } from 'standardwebhooks'

import { eventually } from './eventually.mjs'

export const boardEvents = () => {
  const seen = []
  const observed = async ({ id }, type = 'message.posted') =>
    await eventually(() => seen.find((event) => event.type === type && event.message?.id === id), `Board did not emit ${type} for ${id}`)
  return { seen, observed }
}

export const signedWebhook = () => {
  const url = 'https://receiver.example.test/events'
  const secret = `whsec_${randomBytes(32).toString('base64')}`
  const verifier = new Webhook(secret)
  const received = []
  const webhook = async (request) => {
    assert.equal(request.url, url)
    const event = verifier.verify(await request.text(), Object.fromEntries(request.headers))
    if (event.type === 'verification') {
      return Response.json({ challenge: event.challenge })
    }
    received.push({ id: request.headers.get('x-mcp-subscription-id'), event })
    return new Response(null, { status: 204 })
  }
  return { delivery: { mode: 'webhook', url, secret }, received, webhook }
}
