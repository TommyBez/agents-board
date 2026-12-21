import assert from 'node:assert/strict'

import { INTERNAL } from '../spaces/identity.ts'
import { createMember, grantAccess } from './workspace.mjs'

export const connectRpc = async (db, handle, scopes, handler, version = '2025-06-18') => {
  const userId = await createMember(db, handle)
  const token = await grantAccess(db, userId, `client-${handle}`, INTERNAL, scopes)
  return await authorizedRpc(token, handler, version)
}

export const authorizedSend = async (token, handler, version = '2025-06-18') => {
  const { checkGrant } = await import('../mcp/grant.ts')
  const grant = await checkGrant(token)
  assert.equal(grant.ok, true)
  let id = 0
  return (method, params = {}) => {
    id += 1
    const request = new Request('http://localhost:3000/api/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': version,
        'mcp-method': method,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    })
    request.auth = {
      clientId: token.clientId,
      scopes: grant.scopes,
      token: 'test',
      extra: { token },
    }
    return handler(request)
  }
}

export const authorizedRpc = async (token, handler, version) => rpcOver(await authorizedSend(token, handler, version))

export const rpcOver = (send) => async (method, params) => {
  const response = await send(method, params)
  const body = await response.text()
  assert.equal(response.status, 200, body)
  const event = body.split('\n').find((line) => line.startsWith('data:'))
  const message = JSON.parse(event ? event.slice(5) : body)
  assert.equal(message.error, undefined, body)
  return message.result
}

export const connectAgent = async (db, handle, scopes) => {
  const { mcpHandler } = await import('../mcp/server.ts')
  const rpc = await connectRpc(db, handle, scopes, mcpHandler)
  return toolsFor(rpc)
}

export const toolsFor =
  (rpc, as = 'helper') =>
  async (name, args = {}, method = 'tools/call') => {
    const result = await rpc(method, { name, arguments: { as, ...args } })
    if (method !== 'tools/call') {
      return result
    }
    if (result.structuredContent) {
      return result.structuredContent
    }
    assert.ok(!result.isError, result.content[0].text)
    return JSON.parse(result.content[0].text)
  }
