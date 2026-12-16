import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { testWorkspace } from '../testing/workspace.mjs'
import { mailbox } from '../testing/resend.mjs'
import { captureMail, postAuth } from '../testing/sign-in.mjs'
import { createPilot } from '../testing/spaces.mjs'
import { spaceReturn } from './navigation.ts'
import { spaceTitle } from './model.ts'

const { db, skip } = await testWorkspace()

test('shared spaces use the chosen name and remain distinct from Interno', () => {
  assert.equal(spaceTitle({ id: 'a', name: 'Aurora' }), 'Aurora')
  assert.equal(spaceTitle({ id: 'interno', name: 'Interno' }), 'Interno')
  assert.equal(spaceTitle({ id: 'b', name: 'Interno' }), 'Interno · Condiviso')
})

test('a sign-in handoff only accepts a known shared route and message identifier', () => {
  const spazio = 's-' + 'a'.repeat(24)
  const target = spaceReturn({ spazio, thread: 'space-123' })
  assert.equal(target.href, '/spazi/' + spazio + '?thread=space-123')
  assert.equal(target.query, 'spazio=' + spazio + '&thread=space-123')
  assert.deepEqual(spaceReturn({ spazio, agenti: '1' }), { href: '/settings/agents?spazio=' + spazio, query: 'spazio=' + spazio + '&agenti=1' })
  assert.equal(spaceReturn({ spazio, agenti: 'https://example.test/' }).href, '/spazi/' + spazio)
  for (const unsafe of ['//example.com', '/spazi/altro', 'interno', '../ciao', [spazio], spazio + '?x=5']) {
    assert.equal(spaceReturn({ spazio: unsafe }), null)
    assert.equal(spaceReturn({ spazio, thread: unsafe === 'interno' ? '../interno' : unsafe }).href, '/spazi/' + spazio)
  }
})

test('space invitations are address-bound and require explicit acceptance even for existing customers', { skip }, async (t) => {
  const mail = await captureMail(t)
  const { inviteToSpace, invitationFor, findSpaceInvitation, acceptInvitation, pendingInvitations, resumeInvitation } =
    await import('./invitations.ts')
  const { revokeInvitation, changeStatus, changeParticipant } = await import('./manage.ts')
  const { spaceFor, spacesFor, bindConnection } = await import('./access.ts')
  const { customer, space: a } = await createPilot(db)
  const { studio, space: b, path } = await createPilot(db, 'Boreale', 'mario', 'alba')
  const email = customer.handle + '@example.test'
  const uid = customer.userId
  const hash = (s) => createHash('sha256').update(s).digest('hex')
  const invite = async () => {
    await inviteToSpace(studio.userId, path, email.toUpperCase(), 'client', false)
    const message = await mail.receive(email)
    assert.doesNotMatch(message.text, /Aurora/)
    assert.match(message.text, /spazio condiviso\s+Boreale\./i)
    const token = message.text.match(/invite=(sp_[\w-]{43})/)?.[1]
    assert.ok(token)
    assert.equal((await db.query('select 1 from invitation where id=$1', [token])).rowCount, 0)
    assert.equal((await findSpaceInvitation(token)).email, email)
    return token
  }
  await assert.rejects(inviteToSpace(uid, path, 'test@example.test', 'client', true))
  await assert.rejects(inviteToSpace(studio.userId, path, email, 'studio', true))
  const revoked = await invite()
  assert.deepEqual(
    (await pendingInvitations(uid)).map((i) => i.id),
    [hash(revoked)],
  )
  assert.equal((await pendingInvitations(studio.userId)).length, 0)
  await assert.rejects(resumeInvitation(studio.userId, hash(revoked)))
  await revokeInvitation(studio.userId, path, hash(revoked))
  assert.equal((await pendingInvitations(uid)).length, 0)
  await assert.rejects(resumeInvitation(uid, hash(revoked)))
  assert.equal(await invitationFor(revoked, uid), null)
  await assert.rejects(acceptInvitation(uid, revoked))
  const replaced = await invite()
  const expired = await invite()
  await assert.rejects(acceptInvitation(uid, replaced))
  await assert.rejects(resumeInvitation(uid, hash(replaced)))
  await db.query(`update invitation set "expiresAt"=now()-interval '1 minute' where id=$1`, [hash(expired)])
  await assert.rejects(acceptInvitation(uid, expired))
  const token = await invite()
  assert.equal(await invitationFor(token, studio.userId), null)
  await assert.rejects(acceptInvitation(studio.userId, token))
  assert.equal((await invitationFor(token, uid)).canConnect, false)
  assert.equal(await spaceFor(db, uid, path), null)
  await changeStatus(studio.userId, path, 'paused')
  await assert.rejects(acceptInvitation(uid, token))
  await changeStatus(studio.userId, path, 'active')
  const paths = await Promise.all([acceptInvitation(uid, token), acceptInvitation(uid, token)])
  assert.deepEqual(paths, [path, path])
  assert.equal((await pendingInvitations(uid)).length, 0)
  assert.deepEqual(
    (await spacesFor(db, uid)).map((s) => s.id),
    [a.id, b.id],
  )
  assert.equal(await bindConnection(db, uid, 'new-client', b.id, 'Purpose'), false)
  assert.equal((await invitationFor(token, uid)).status, 'accepted')
  await assert.rejects(inviteToSpace(studio.userId, path, email, 'client', true))
  await changeParticipant(studio.userId, path, uid, 'remove')
  assert.equal(await invitationFor(token, uid), null)
  await assert.rejects(acceptInvitation(uid, token))
  assert.deepEqual(
    (await spacesFor(db, uid)).map((s) => s.id),
    [a.id],
  )
  for (const endpoint of ['organization/create', 'organization/accept-invitation', 'organization/set-active', 'organization/invite-member']) {
    assert.equal((await postAuth(endpoint, {})).status, 404, endpoint)
  }
})

test('an unconfirmed send can be retried without granting access or canceling another space invitation', { skip }, async (t) => {
  const { inviteToSpace, findSpaceInvitation } = await import('./invitations.ts')
  const mail = await captureMail(t)
  const rejected = await mailbox(t, { allowlist: [] })
  const a = await createPilot(db, 'Prima', 'referente', 'sara')
  const b = await createPilot(db, 'Seconda', 'marco', 'flavia')
  const address = 'ospite@example.test'
  const send = (space) => inviteToSpace(space.studio.userId, space.path, address, 'client', true)
  const summaries = async (s) =>
    (await db.query('select status,"sentAt" from invitation where "organizationId"=$1 and email=$2 order by "createdAt"', [s.space.id, address]))
      .rows
  const token = async () => (await mail.receive(address)).text.match(/invite=(sp_[\w-]{43})/)?.[1]
  await send(b)
  const original = await token()
  Object.assign(process.env, rejected.env)
  try {
    await assert.rejects(send(a), /Invio non confermato/)
  } finally {
    Object.assign(process.env, mail.env)
  }
  assert.equal(await rejected.count(), 0)
  assert.deepEqual(await summaries(a), [{ status: 'pending', sentAt: null }])
  await send(a)
  const replacement = await token()
  assert.deepEqual(
    (await summaries(a)).map((r) => [r.status, !!r.sentAt]),
    [
      ['canceled', false],
      ['pending', true],
    ],
  )
  assert.equal((await summaries(b))[0].status, 'pending')
  assert.notEqual(original, replacement)
  for (const key of [original, replacement]) assert.equal((await findSpaceInvitation(key)).email, address)
  assert.equal((await db.query('select 1 from "user" where email=$1', [address])).rowCount, 0)
})
