import assert from 'node:assert/strict'
import { authorizedSend, rpcOver, toolsFor } from './mcp.mjs'
import { createMember, grantAccess, joinSpace } from './workspace.mjs'

export async function createPilot(db, name = 'Aurora', owner = 'admin', client = 'giulia') {
  const { createSpace, changeStatus } = await import('../spaces/manage.ts')
  const { openSpace } = await import('../spaces/access.ts')
  const userId = await createMember(db, owner)
  const studio = { userId, handle: owner, isAdmin: true, internal: true }
  const path = await createSpace(studio, name, 'Controlliamo le bozze condivise.', 'Rivedi la prima bozza.')
  assert.match(path, /^s-[a-f0-9]{24}$/)
  assert.equal(await openSpace(db, userId, path), null)
  await changeStatus(userId, path, 'active')
  const space = await openSpace(db, userId, path)
  assert.equal(space.manager, true)
  const customer = await addClient(db, space, client, true)
  return { studio, space, customer, path }
}

export async function addClient(db, space, handle, lead = false) {
  const userId = await createMember(db, handle, { internal: false })
  await joinSpace(db, userId, space.id, 'client')
  if (lead) await db.query(`update organization set "clientLeadId"=$1 where id=$2`, [userId, space.id])
  return { userId, handle }
}

export async function connectIn(db, space, person, name, scopes) {
  const { mcpHandler } = await import('../mcp/server.ts')
  const clientId = name + '-' + space.id
  const token = await grantAccess(db, person.userId, clientId, space.id, scopes)
  const send = await authorizedSend(token, mcpHandler)
  const call = toolsFor(rpcOver(send), name)
  const me = await call('whoami')
  assert.equal(me.space?.channel, space.path, JSON.stringify(me))
  return { call, send, clientId, me, token, handle: me.you.handle }
}
