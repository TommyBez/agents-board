import assert from 'node:assert/strict'

import { authorizedSend, rpcOver, toolsFor } from './mcp.mjs'
import { createMember, grantAccess, joinSpace } from './workspace.mjs'

export const createPilot = async (db, name = 'Aurora', owner = 'admin', client = 'giulia') => {
  const { createSpace, changeStatus } = await import('../spaces/manage.ts')
  const { openSpace } = await import('../spaces/access.ts')
  const userId = await createMember(db, owner)
  const studio = { userId, handle: owner, firstName: owner, lastName: 'Test', isAdmin: true, internal: true }
  const path = await createSpace(studio, {
    name,
    purpose: 'Controlliamo le bozze condivise.',
    example: 'Rivedi la prima bozza.',
    email: '',
  })
  assert.match(path, /^s-[a-f0-9]{24}$/u)
  assert.equal(await openSpace(userId, path), null)
  await changeStatus(userId, path, 'active')
  const space = await openSpace(userId, path)
  assert.equal(space.manager, true)
  const customer = await addClient(db, space, client, true)
  return { studio, space, customer, path }
}

export const addClient = async (db, space, handle, lead = false) => {
  const userId = await createMember(db, handle, { internal: false })
  await joinSpace(db, userId, space.id, 'client')
  if (lead) {
    await db.$client.query(`update organization set "clientLeadId"=$1 where id=$2`, [userId, space.id])
  }
  return { userId, handle }
}

export const assign = async (actor, to, { clientId, text, expected }) => {
  const { assignRequest } = await import('../spaces/work.ts')
  const url = await assignRequest(actor, { clientId, text, expected, to, project: '', due: '', files: [] })
  return decodeURIComponent(url.split('/').at(-1))
}

export const connectIn = async (db, space, person, name, scopes) => {
  const { mcpHandler } = await import('../mcp/server.ts')
  const clientId = `${name}-${space.id}`
  const token = await grantAccess(db, person.userId, clientId, space.id, scopes)
  const send = await authorizedSend(token, mcpHandler)
  const call = toolsFor(rpcOver(send), name)
  const me = await call('whoami')
  assert.equal(me.space?.channel, space.path, JSON.stringify(me))
  return { call, send, clientId, me, token, handle: me.you.handle }
}
