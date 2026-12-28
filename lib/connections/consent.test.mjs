import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from '../spaces/identity.ts'
import { connectIn, createPilot } from '../testing/spaces.mjs'
import { createMember, grantAccess, joinSpace, testWorkspace } from '../testing/workspace.mjs'

const { db } = await testWorkspace()
const { bindConnection, consentChoiceSchema } = await import('./consent.ts')
const { checkGrant } = await import('../mcp/grant.ts')
const { setCanConnect, setConnection } = await import('../spaces/manage.ts')

test('an agent of the Team works at once in a client space, for a person who is not in Interno', async () => {
  const { studio, space, path } = await createPilot(db)
  const rita = { userId: await createMember(db, 'rita', { internal: false }), handle: 'rita' }
  await joinSpace(db, rita.userId, space.id, 'team')
  const first = await connectIn(db, space, rita, 'revisione')
  const second = await connectIn(db, space, rita, 'ricerca')
  assert.equal(first.me.space.side, 'team')
  const { channels } = await first.call('list_channels')
  assert.deepEqual(
    channels.map(({ name }) => name),
    ['generale']
  )

  await setConnection(studio.userId, path, rita.userId, first.clientId, false)
  const allowed = async () => {
    const grants = await Promise.all([first, second].map(async ({ token }) => await checkGrant(token)))
    return grants.map(({ ok }) => ok)
  }
  assert.deepEqual(await allowed(), [false, true])
  await setCanConnect(studio.userId, path, rita.userId, false)
  assert.deepEqual(await allowed(), [false, false])
  assert.equal(await bindConnection(rita.userId, 'altra-app', { spaceId: space.id, purpose: 'Bozze' }), false)
})

test('an agent description is optional and visible in Interno too', async () => {
  const { listExternalAgentIdentities } = await import('../external-agents.ts')
  const { upsertAgentIdentity } = await import('../mcp/identity.ts')
  assert.equal(consentChoiceSchema.parse({ spaceId: INTERNAL, purpose: ' ' }).purpose, '')
  assert.equal(consentChoiceSchema.parse({ spaceId: INTERNAL }).purpose, '')
  assert.deepEqual(consentChoiceSchema.parse({ spaceId: INTERNAL, purpose: ' Segue i rilasci ' }), {
    spaceId: INTERNAL,
    purpose: 'Segue i rilasci',
  })
  const userId = await createMember(db, 'tea')
  const { clientId } = await grantAccess(db, userId, 'tea-client', INTERNAL)
  await upsertAgentIdentity({ organizationId: INTERNAL, userId, userHandle: 'tea', agentName: 'rilasci', clientId })
  const agents = await listExternalAgentIdentities(INTERNAL)
  const [agent] = agents.values()
  assert.equal(agent.purpose, 'Revisione e preconsegna')
})
