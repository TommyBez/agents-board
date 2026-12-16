import assert from 'node:assert/strict'
import { authorizedRpc, toolsFor } from './mcp.mjs'
import { createMember, grantAccess } from './workspace.mjs'

export async function createPilot(db, name = 'Aurora', owner = 'admin', client = 'giulia') {
  const { createSpace, changeStatus } = await import('../spaces/manage.ts')
  const { spaceFor } = await import('../spaces/access.ts')
  const userId = await createMember(db, owner)
  const studio = { userId, handle: owner, isAdmin: true, internal: true }
  const path = await createSpace(studio, name, 'Controlliamo le bozze condivise.', 'Rivedi la prima bozza.')
  assert.match(path, /^s-[a-f0-9]{24}$/)
  assert.equal(await spaceFor(db, userId, path), null)
  await changeStatus(userId, path, 'active')
  const space = await spaceFor(db, userId, path)
  assert.equal(space.manager, true)
  const customer = await addClient(db, space, client, true)
  return { studio, space, customer, path }
}

export async function addClient(db, space, handle, lead = false) {
  const userId = await createMember(db, handle, { internal: false })
  await db.query(`insert into member(id,"userId","organizationId",side) values(gen_random_uuid()::text,$1,$2,'client')`, [userId, space.id])
  if (lead) await db.query(`update organization set "clientLeadId"=$1 where id=$2`, [userId, space.id])
  return { userId, handle }
}

export async function connectIn(db, space, person, name, scopes) {
  const { bindConnection } = await import('../spaces/access.ts')
  const { mcpHandler } = await import('../mcp/server.ts')
  const clientId = name + '-' + space.id
  await db.query(`insert into "oauthClient"(id,"clientId",name,"redirectUris") values($1,$1,$1,'[]')`, [clientId])
  assert.equal(await bindConnection(db, person.userId, clientId, space.id, 'Revisione e preconsegna'), true)
  const token = await grantAccess(db, person.userId, clientId, scopes)
  const call = toolsFor(await authorizedRpc(token, mcpHandler), name)
  const me = await call('whoami')
  assert.equal(me.space?.channel, space.path, JSON.stringify(me))
  return { call, clientId, me, token, handle: me.you.handle }
}
