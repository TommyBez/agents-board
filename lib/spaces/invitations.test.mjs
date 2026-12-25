import assert from 'node:assert/strict'
import { test } from 'node:test'

import { mailbox } from '../testing/resend.mjs'
import { captureMail, postAuth } from '../testing/sign-in.mjs'
import { createPilot } from '../testing/spaces.mjs'
import { expireSpaceInvitation } from '../testing/time.mjs'
import { testWorkspace } from '../testing/workspace.mjs'
import { spaceTitle } from './model.ts'
import { spaceReturn } from './routes.ts'

const { db } = await testWorkspace()

const inviteToken = (text) => text.match(/invite=(?<token>sp_[\w-]{43})/u)?.groups.token

test('shared spaces use the chosen name and remain distinct from Interno', () => {
  assert.equal(spaceTitle({ id: 'a', name: 'Aurora' }), 'Aurora')
  assert.equal(spaceTitle({ id: 'interno', name: 'Interno' }), 'Interno')
  assert.equal(spaceTitle({ id: 'b', name: 'Interno' }), 'Interno · Condiviso')
})

test('a sign-in handoff only accepts a known shared route and message identifier', () => {
  const spazio = `s-${'a'.repeat(24)}`
  const target = spaceReturn({ spazio, conversazione: 'space-123' })
  assert.equal(target.href, `/spazi/${spazio}/conversazione/space-123`)
  assert.equal(target.query, `spazio=${spazio}&conversazione=space-123`)
  assert.deepEqual(spaceReturn({ spazio, agenti: '1' }), {
    space: spazio,
    href: `/settings/agents?spazio=${spazio}`,
    query: `spazio=${spazio}&agenti=1`,
  })
  assert.equal(spaceReturn({ spazio, agenti: 'https://example.test/' }).href, `/spazi/${spazio}`)
  for (const unsafe of ['//example.com', '/spazi/altro', 'interno', '../ciao', [spazio], `${spazio}?x=5`]) {
    assert.equal(spaceReturn({ spazio: unsafe }), null)
    assert.equal(spaceReturn({ spazio, conversazione: unsafe === 'interno' ? '../interno' : unsafe }).href, `/spazi/${spazio}`)
  }
})

test('space invitations are address-bound and require explicit acceptance even for existing customers', async (t) => {
  const mail = await captureMail(t)
  const { inviteToSpace, invitationFor, findSpaceInvitation, acceptInvitation, pendingInvitations } = await import('./invitations.ts')
  const { revokeInvitation, changeStatus, removeMember } = await import('./manage.ts')
  const { openSpace, openSpaces } = await import('./access.ts')
  const { bindConnection } = await import('../connections/consent.ts')
  const { customer, space: a } = await createPilot(db)
  const { studio, space: b, path } = await createPilot(db, 'Boreale', 'mario', 'alba')
  const email = `${customer.handle}@example.test`
  const uid = customer.userId
  const invite = async () => {
    await inviteToSpace(studio, path, email.toUpperCase(), 'client', false)
    const message = await mail.receive(email)
    assert.doesNotMatch(message.text, /Aurora/u)
    assert.match(message.text, /spazio condiviso\s+Boreale\./iu)
    assert.match(message.text, /\d{4}.*\d{2}:\d{2} \(ora italiana\)/u)
    const token = inviteToken(message.text)
    assert.ok(token)
    const { rows } = await db.$client.query('select * from invitation')
    assert.ok(!JSON.stringify(rows).includes(token))
    const found = await findSpaceInvitation(token)
    assert.equal(found.email, email)
    const { id } = await invitationFor(token, uid)
    const pending = await pendingInvitations(uid)
    assert.deepEqual(
      pending.map((row) => row.id),
      [id]
    )
    return { token, id }
  }
  await assert.rejects(inviteToSpace(customer, path, 'test@example.test', 'client', true))
  await assert.rejects(inviteToSpace(studio, path, email, 'team', true))
  const revoked = await invite()
  assert.deepEqual(await pendingInvitations(studio.userId), [])
  await assert.rejects(acceptInvitation(studio.userId, revoked.id))
  await revokeInvitation(studio.userId, path, revoked.id)
  assert.deepEqual(await pendingInvitations(uid), [])
  assert.equal(await invitationFor(revoked.token, uid), null)
  await assert.rejects(acceptInvitation(uid, revoked.id))
  const replaced = await invite()
  const expired = await invite()
  await assert.rejects(acceptInvitation(uid, replaced.id))
  await expireSpaceInvitation(db, expired.id)
  await assert.rejects(acceptInvitation(uid, expired.id))
  const { token, id } = await invite()
  assert.equal(await invitationFor(token, studio.userId), null)
  await assert.rejects(acceptInvitation(studio.userId, id))
  const offered = await invitationFor(token, uid)
  assert.equal(offered.canConnect, false)
  assert.equal(await openSpace(uid, path), null)
  await changeStatus(studio.userId, path, 'paused')
  await assert.rejects(acceptInvitation(uid, id))
  await changeStatus(studio.userId, path, 'active')
  const paths = await Promise.all([acceptInvitation(uid, id), acceptInvitation(uid, id)])
  assert.deepEqual(paths, [path, path])
  assert.deepEqual(await pendingInvitations(uid), [])
  const joined = await openSpaces(uid)
  assert.deepEqual(
    joined.map((s) => s.id),
    [a.id, b.id]
  )
  assert.equal(await bindConnection(uid, 'new-client', { spaceId: b.id, purpose: 'Purpose' }), false)
  const accepted = await invitationFor(token, uid)
  assert.equal(accepted.status, 'accepted')
  await assert.rejects(inviteToSpace(studio, path, email, 'client', true))
  await removeMember(studio.userId, path, uid)
  assert.equal(await invitationFor(token, uid), null)
  await assert.rejects(acceptInvitation(uid, id))
  const remaining = await openSpaces(uid)
  assert.deepEqual(
    remaining.map((s) => s.id),
    [a.id]
  )
  await Array.fromAsync(
    ['organization/create', 'organization/accept-invitation', 'organization/set-active', 'organization/invite-member'],
    async (endpoint) => {
      const { status } = await postAuth(endpoint, {})
      assert.equal(status, 404, endpoint)
    }
  )
})

test('an unconfirmed send can be retried without granting access or canceling another space invitation', async (t) => {
  const { inviteToSpace, findSpaceInvitation } = await import('./invitations.ts')
  const { spaceInvitations } = await import('./manage.ts')
  const mail = await captureMail(t)
  const rejected = await mailbox(t, { allowlist: [] })
  const a = await createPilot(db, 'Prima', 'referente', 'sara')
  const b = await createPilot(db, 'Seconda', 'marco', 'flavia')
  const address = 'ospite@example.test'
  const send = async (space) => await inviteToSpace(space.studio, space.path, address, 'client', true)
  const summaries = async ({ space }) => {
    const invitations = await spaceInvitations(space)
    return invitations.map(({ status, sentAt }) => ({ status, sent: Boolean(sentAt) }))
  }
  const token = async () => {
    const { text } = await mail.receive(address)
    return inviteToken(text)
  }
  await send(b)
  const original = await token()
  Object.assign(process.env, rejected.env)
  try {
    t.mock.method(console, 'error', () => {})
    assert.equal(await send(a), false)
  } finally {
    Object.assign(process.env, mail.env)
  }
  assert.equal(await rejected.count(), 0)
  assert.deepEqual(await summaries(a), [{ status: 'pending', sent: false }])
  await send(a)
  const replacement = await token()
  assert.deepEqual(await summaries(a), [
    { status: 'pending', sent: true },
    { status: 'canceled', sent: false },
  ])
  assert.deepEqual(await summaries(b), [{ status: 'pending', sent: true }])
  assert.notEqual(original, replacement)
  for (const { email } of await Promise.all([original, replacement].map(async (key) => await findSpaceInvitation(key)))) {
    assert.equal(email, address)
  }
  const { rowCount } = await db.$client.query('select 1 from "user" where email=$1', [address])
  assert.equal(rowCount, 0)
})
