import assert from 'node:assert/strict'

import { INTERNAL } from '../spaces/model.ts'
import { createMember, grantAccess } from './workspace.mjs'

export const connectRpc = async (db, handle, scopes, handler, version = '2025-06-18') => {
  const userId = await createMember(db, handle)
  const token = await grantAccess(db, userId, `client-${handle}`, INTERNAL, scopes)
  return await authorizedRpc(token, handler, version)
}

export const authOf = async (token) => {
  const { checkGrant } = await import('../mcp/grant.ts')
  const { ok, scopes } = await checkGrant(token)
  assert.equal(ok, true)
  return { clientId: token.clientId, scopes, token: 'test', extra: { token } }
}

export const authorizedSend = async (token, handler, version = '2025-06-18') => {
  const auth = await authOf(token)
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
    request.auth = auth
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
  async (name, args = {}) => {
    const { structuredContent, isError, content } = await rpc('tools/call', { name, arguments: { as, ...args } })
    if (structuredContent) {
      return structuredContent
    }
    assert.ok(!isError, content[0].text)
    return JSON.parse(content[0].text)
  }

export const refused = async (answer, code) => {
  const { error, ...rest } = await answer
  assert.equal(error?.code, code, JSON.stringify(rest))
  return error.message
}

export const reached = (t, team, profile, pick, name) => {
  const { promise, resolve } = Promise.withResolvers()
  const as = team.as.bind(team)
  t.mock.method(team, 'as', (...args) => {
    const instance = as(...args)
    if (args[0] === profile) {
      const owner = pick(instance)
      const original = owner[name].bind(owner)
      t.mock.method(owner, name, (...input) => {
        resolve()
        return original(...input)
      })
    }
    return instance
  })
  return promise
}
