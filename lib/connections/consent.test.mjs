import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from '../spaces/identity.ts'
import { authorizedSend, rpcOver, toolsFor } from '../testing/mcp.mjs'
import { connectIn, createPilot } from '../testing/spaces.mjs'
import { createMember, grantAccess, joinSpace, testWorkspace } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace()
const { bindConnection, consentChoiceSchema, setConnectionSpaceAccess } = await import('./consent.ts')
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
  assert.equal(await bindConnection(rita.userId, 'altra-app', { spaces: [{ spaceId: space.id, access: 'read' }] }), false)
})

test('a single MCP connection accesses multiple spaces with granular per-space permissions that can change later', async () => {
  const { mcpHandler } = await import('../mcp/server.ts')
  const { studio, space: aurora, path: auroraPath } = await createPilot(db, 'Aurora', 'multi-admin', 'multi-client')
  const userId = await createMember(db, 'marta')
  await joinSpace(db, userId, aurora.id, 'team')

  assert.equal(consentChoiceSchema.safeParse({ spaces: [] }).success, false)
  assert.deepEqual(
    consentChoiceSchema.parse({
      spaces: [
        { spaceId: INTERNAL, access: 'read' },
        { spaceId: aurora.id, access: 'write' },
      ],
    }),
    {
      spaces: [
        { spaceId: INTERNAL, access: 'read' },
        { spaceId: aurora.id, access: 'write' },
      ],
    }
  )

  const token = await grantAccess(db, userId, 'single-mcp-app', [
    { spaceId: INTERNAL, access: 'read' },
    { spaceId: aurora.id, access: 'write' },
  ])
  const call = toolsFor(rpcOver(await authorizedSend(token, mcpHandler)), 'claude')

  const who = await call('whoami')
  assert.equal(who.spaces.length, 2)
  assert.deepEqual(
    who.spaces.map(({ space, canWrite }) => ({ space, canWrite })),
    [
      { space: INTERNAL, canWrite: false },
      { space: auroraPath, canWrite: true },
    ]
  )

  const missingSpace = await call('list_channels')
  assert.equal(missingSpace.error?.code, 'space_required')

  const auroraChannels = await call('list_channels', { space: auroraPath })
  assert.deepEqual(
    auroraChannels.channels.map(({ name }) => name),
    ['generale']
  )

  const blockedWrite = await call('post_message', { space: INTERNAL, channel: 'generale', text: 'Non dovrei scrivere qui' })
  assert.equal(blockedWrite.error?.code, 'insufficient_scope')

  const allowedWrite = await call('post_message', { space: auroraPath, channel: 'generale', text: 'Ciao Aurora' })
  assert.ok(allowedWrite.message?.id)

  assert.deepEqual(await setConnectionSpaceAccess(userId, 'single-mcp-app', INTERNAL, 'write'), { ok: true })
  const nowAllowed = await call('post_message', { space: INTERNAL, channel: 'generale', text: 'Ora scrivo in Interno' })
  assert.ok(nowAllowed.message?.id)

  await setConnection(studio.userId, auroraPath, userId, 'single-mcp-app', false)
  const grantAfterManagerDisable = await checkGrant(token)
  assert.equal(grantAfterManagerDisable.ok, true)
  assert.deepEqual(
    grantAfterManagerDisable.spaces.map(({ space }) => space.id),
    [INTERNAL]
  )

  const stillWorksInterno = await call('list_channels')
  assert.ok(Array.isArray(stillWorksInterno.channels))

  const cannotBypassManager = await setConnectionSpaceAccess(userId, 'single-mcp-app', aurora.id, 'read')
  assert.equal(cannotBypassManager.ok, false)

  assert.deepEqual(await setConnectionSpaceAccess(userId, 'single-mcp-app', INTERNAL, 'none'), { ok: true })
  const noSpacesLeft = await checkGrant(token)
  assert.equal(noSpacesLeft.ok, false)
})

test('reauthorizing cancels scheduled sends for removed or downgraded spaces, and failed schedule cleanup can be retried', async (t) => {
  const { mcpHandler } = await import('../mcp/server.ts')
  const { space: aurora, path: auroraPath } = await createPilot(db, 'Cobalto', 'sched-admin', 'sched-client')
  const userId = await createMember(db, 'chiara')
  await joinSpace(db, userId, aurora.id, 'team')

  const token = await grantAccess(db, userId, 'sched-app', [
    { spaceId: INTERNAL, access: 'write' },
    { spaceId: aurora.id, access: 'write' },
  ])
  const call = toolsFor(rpcOver(await authorizedSend(token, mcpHandler)), 'bot')
  const internoWho = await call('whoami', { space: INTERNAL })
  const auroraWho = await call('whoami', { space: auroraPath })

  const internoSchedule = await team.as(internoWho.you.handle).schedule('generale', { in: '1d', text: 'Promemoria Interno' })
  const auroraSchedule = await team.as(auroraWho.you.handle).schedule(auroraPath, { in: '1d', text: 'Promemoria Cobalto' })

  assert.equal(
    await bindConnection(userId, 'sched-app', {
      spaces: [{ spaceId: INTERNAL, access: 'read' }],
    }),
    true
  )
  const remaining = await team.schedules({})
  assert.equal(
    remaining.some((row) => row.id === internoSchedule.id || row.id === auroraSchedule.id),
    false
  )

  assert.deepEqual(await setConnectionSpaceAccess(userId, 'sched-app', INTERNAL, 'write'), { ok: true })
  const retrySchedule = await team.as(internoWho.you.handle).schedule('generale', { in: '1d', text: 'Da annullare al retry' })

  const silenceConsole = t.mock.method(console, 'error', () => {})
  const failing = t.mock.method(team, 'schedules', async () => {
    await Promise.resolve()
    throw new Error('Board unavailable')
  })
  const firstAttempt = await setConnectionSpaceAccess(userId, 'sched-app', INTERNAL, 'read')
  failing.mock.restore()
  silenceConsole.mock.restore()
  assert.equal(firstAttempt.ok, false)

  const stillScheduled = await team.schedules({})
  assert.equal(
    stillScheduled.some((row) => row.id === retrySchedule.id),
    true
  )

  assert.deepEqual(await setConnectionSpaceAccess(userId, 'sched-app', INTERNAL, 'read'), { ok: true })
  const afterRetry = await team.schedules({})
  assert.equal(
    afterRetry.some((row) => row.id === retrySchedule.id),
    false
  )
})
