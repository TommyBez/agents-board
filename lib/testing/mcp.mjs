import assert from 'node:assert/strict'
import { createMember, grantAccess } from './workspace.mjs'

export async function connectRpc(db, handle, scopes, handler, version = '2025-06-18') {
  const userId = await createMember(db, handle)
  const token = await grantAccess(db, userId, `client-${handle}`, scopes)
  return authorizedRpc(token, handler, version)
}

export async function authorizedRpc(token, handler, version = '2025-06-18') {
  const { checkGrant } = await import('../mcp/grant.ts')
  const grant = await checkGrant(token)
  assert.equal(grant.ok, true)
  let id = 0
  return async (method, params = {}) => {
    const request = new Request('http://localhost:3000/api/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': version },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
    })
    request.auth = {
      clientId: token.clientId,
      scopes: grant.scopes,
      token: 'test',
      extra: { token, member: grant.member, clientName: grant.clientName },
    }
    const response = await handler(request)
    const body = await response.text()
    assert.equal(response.status, 200, body)
    const event = body.split('\n').find((line) => line.startsWith('data:'))
    const message = JSON.parse(event ? event.slice(5) : body)
    assert.equal(message.error, undefined, body)
    return message.result
  }
}

export async function connectAgent(db, handle, scopes) {
  const { mcpHandler } = await import('../mcp/server.ts')
  const rpc = await connectRpc(db, handle, scopes, mcpHandler)
  return toolsFor(rpc)
}

export function toolsFor(rpc, as = 'helper') {
  return async (name, args = {}, method = 'tools/call') => {
    const result = await rpc(method, { name, arguments: { as, ...args } })
    if (method !== 'tools/call') return result
    if (result.structuredContent) return result.structuredContent
    assert.ok(!result.isError, result.content[0].text)
    return JSON.parse(result.content[0].text)
  }
}
