import 'server-only'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { LookupAddress } from 'node:dns'
import { lookup } from 'node:dns/promises'
import { request } from 'node:https'
import { isIP } from 'node:net'
import type { LookupFunction } from 'node:net'

import { ProtocolError } from '@modelcontextprotocol/server'
import { checkRateLimit } from '@vercel/firewall'
import ipaddr from 'ipaddr.js'
import type { ExperimentalMcpWebhookDelivery, ExperimentalMcpWebhookFailure } from 'mcp-handler'
import { Webhook } from 'standardwebhooks'
import { z } from 'zod'

import { eventOwner } from './policy'
import { verifiedEndpoint } from './store'

interface Target {
  id: string
  url: string
  secret: string
}
export type WebhookTransport = (request: Request, verification?: boolean) => Promise<Response>

export const checkChallengeLimit = async (principal: string, check = checkRateLimit) => {
  const rule = process.env.BOARD_EVENTS_RATE_LIMIT_ID?.trim()
  if (rule === undefined || rule === '') {
    return
  }
  const { workspace, resource, userId } = eventOwner(principal)
  const rateLimitKey = createHash('sha256')
    .update(JSON.stringify([workspace, userId]))
    .digest('hex')
  const { error, rateLimited } = await check(rule, { rateLimitKey, headers: { host: new URL(resource).host }, timeout: 1500 })
  if (rateLimited || error) {
    throw new ProtocolError(-32_013, 'Endpoint verification unavailable')
  }
}

const GLOBAL_UNICAST = ipaddr.parseCIDR('2000::/3')

export const publicAddress = (address: string) => {
  if (!isIP(address)) {
    return false
  }
  const ip = ipaddr.parse(address)
  return ip.range() === 'unicast' && (ip.kind() === 'ipv4' || ip.match(GLOBAL_UNICAST))
}

const approvedAddresses = async (hostname: string): Promise<LookupAddress[] | Error> => {
  try {
    const records = await lookup(hostname, { all: true })
    return records.length && records.every(({ address }) => publicAddress(address)) ? records : new Error('Invalid address')
  } catch (error) {
    return error instanceof Error ? error : new Error('Invalid address')
  }
}

const answerWithApprovedAddresses = async (...[hostname, options, done]: Parameters<LookupFunction>) => {
  const records = await approvedAddresses(hostname)
  if (records instanceof Error) {
    done(records, '', 0)
  } else if (options.all === true) {
    done(null, records)
  } else {
    done(null, records[0].address, records[0].family)
  }
}

const connectOnlyToTheAddressesApproved: LookupFunction = (...query) => {
  void answerWithApprovedAddresses(...query)
}

export const postPublic: WebhookTransport = async (input, verification) => {
  const url = new URL(input.url)
  const host = url.hostname.replaceAll(/^\[|\]$/gu, '')
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.hash ||
    (isIP(host) ? !publicAddress(host) : !host.includes('.') || /(?:^|\.)(?:localhost|local|internal)\.?$/iu.test(host))
  ) {
    throw new Error('Invalid callback')
  }
  const body = await input.text()
  const { promise, resolve, reject } = Promise.withResolvers<Response>()
  const req = request(
    url,
    {
      method: 'POST',
      agent: false,
      signal: input.signal,
      rejectUnauthorized: true,
      headers: { ...Object.fromEntries(input.headers), 'content-length': Buffer.byteLength(body) },
      lookup: connectOnlyToTheAddressesApproved,
    },
    (res) => {
      const status = res.statusCode ?? 500
      res.once('error', reject)
      if (verification !== true || status < 200 || status >= 300 || status === 204 || status === 205) {
        res.destroy()
        resolve(new Response(null, { status: status >= 200 && status <= 599 ? status : 502 }))
        return
      }
      const chunks: Buffer[] = []
      let size = 0
      res.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > 4096) {
          res.destroy(new Error('Callback response too large'))
        } else {
          chunks.push(chunk)
        }
      })
      res.once('end', () => {
        resolve(new Response(Buffer.concat(chunks).toString('utf-8'), { status }))
      })
    }
  )
  req.once('upgrade', (_res, socket) => {
    socket.destroy()
    reject(new Error('Invalid callback response'))
  })
  req.once('error', reject)
  req.end(body)
  return await promise
}

export const failureOf = (error: unknown): ExperimentalMcpWebhookFailure => {
  const code = error instanceof Error && 'code' in error ? String(error.code) : ''
  if (code === 'ABORT_ERR' || code === 'ETIMEDOUT') {
    return 'timeout'
  }
  return /TLS|CERT|SSL/u.test(code) ? 'tls_error' : 'connection_refused'
}

export const signedPost = async (
  target: Target,
  payload: object,
  deliveryId: string,
  transport: WebhookTransport,
  signal?: AbortSignal
) => {
  const now = new Date()
  const body = JSON.stringify(payload)
  const timeout = AbortSignal.timeout(8000)
  return await transport(
    new Request(target.url, {
      method: 'POST',
      body,
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: {
        'content-type': 'application/json',
        'x-mcp-subscription-id': target.id,
        'webhook-id': deliveryId,
        'webhook-timestamp': String(Math.floor(now.getTime() / 1000)),
        'webhook-signature': new Webhook(target.secret).sign(deliveryId, now, body),
      },
    }),
    'type' in payload && payload.type === 'verification'
  )
}

const challengeAnswerSchema = z.object({ challenge: z.string() })

export const webhookDelivery = (transport: WebhookTransport = postPublic): ExperimentalMcpWebhookDelivery => ({
  async verifyEndpoint(target, context) {
    if (await verifiedEndpoint(target)) {
      return { verified: true }
    }
    await checkChallengeLimit(context.principal)
    context.signal.throwIfAborted()
    const challenge = randomBytes(32).toString('base64url')
    try {
      const response = await signedPost(target, { type: 'verification', challenge }, randomUUID(), transport, context.signal)
      if (response.status >= 500) {
        return { verified: false, reason: 'http_5xx' }
      }
      if (response.status >= 400) {
        return { verified: false, reason: 'http_4xx' }
      }
      if (response.ok) {
        const answer = challengeAnswerSchema.safeParse(await response.json().catch(() => null))
        if (answer.data?.challenge === challenge) {
          return { verified: true }
        }
      }
      return { verified: false, reason: 'challenge_failed' }
    } catch (error) {
      return { verified: false, reason: failureOf(error) }
    }
  },
})
