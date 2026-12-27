import assert from 'node:assert/strict'

import { isShared } from '../spaces/identity.ts'
import { authorizedSend, rpcOver, toolsFor } from './mcp.mjs'
import { createAdministrator, createMember, grantAccess, joinSpace, sessionOf } from './workspace.mjs'

export const createPilot = async (db, name = 'Aurora', owner = 'admin', client = 'giulia') => {
  const { createSpace, changeStatus } = await import('../spaces/manage.ts')
  const { membership } = await import('../spaces/access.ts')
  const { openSession } = await import('../spaces/session.ts')
  const studio = await createAdministrator(db, owner)
  const { userId } = studio
  const path = await createSpace(studio, name, 'Controlliamo le bozze condivise.', 'Rivedi la prima bozza.')
  assert.match(path, /^s-[a-f0-9]{24}$/u)
  assert.equal(await openSession(studio, path), null)
  await changeStatus(userId, path, 'active')
  const space = await membership(db, userId, path)
  assert.equal(space.status, 'active')
  assert.equal(space.manager, true)
  const customer = await addClient(db, space, client, true)
  return { studio, space, customer, path }
}

export const addColleague = async (db, space, handle) => {
  const userId = await createMember(db, handle)
  if (isShared(space.id)) {
    await joinSpace(db, userId, space.id, 'team')
  }
  return { userId, handle }
}

export const addClient = async (db, space, handle, lead = false) => {
  const userId = await createMember(db, handle, { internal: false })
  await joinSpace(db, userId, space.id, 'client')
  if (lead) {
    await db.$client.query(`update organization set "clientLeadId"=$1 where id=$2`, [userId, space.id])
  }
  return { userId, handle }
}

export const connectIn = async (db, space, person, name, scopes) => {
  const { mcpHandler } = await import('../mcp/server.ts')
  const clientId = `${name}-${space.id}`
  const token = await grantAccess(db, person.userId, clientId, space.id, scopes)
  const send = await authorizedSend(token, mcpHandler)
  const call = toolsFor(rpcOver(send), name)
  const me = await call('whoami')
  assert.equal(me.space?.channel, 'generale', JSON.stringify(me))
  return { call, send, clientId, me, token, handle: me.you.handle }
}

export const actorIn = async (person, path) => {
  const { taskActor } = await import('../tasks/actor.ts')
  return taskActor(await sessionOf(person, path), path)
}

export const assignNew = async (actor, assignee, text = 'Rileggi') => {
  const { createTask } = await import('../tasks/creation.ts')
  const input = {
    text,
    needs: [],
    assignee,
    labels: {},
    attachments: async () => {
      await Promise.resolve()
    },
  }
  const { task } = await createTask(actor, actor.space.path, input)
  return task.id
}
