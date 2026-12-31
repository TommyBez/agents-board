import assert from 'node:assert/strict'
import { test } from 'node:test'

import { actingAs, redirected } from '../testing/actions.mjs'
import { mailbox } from '../testing/resend.mjs'
import { captureMail, invitationToken, postAuth, receiveCode, signIn } from '../testing/sign-in.mjs'
import { createPilot } from '../testing/spaces.mjs'
import { expireInvitation } from '../testing/time.mjs'
import { archiveChannel, createMember, makePrivate, reinstate, suspend, testWorkspace } from '../testing/workspace.mjs'
import { INTERNAL } from './identity.ts'
import { spaceTitle } from './model.ts'
import { spaceReturn } from './routes.ts'

const { db, team } = await testWorkspace({ channels: ['copy', 'confidential', 'old'] })
const {
  acceptInvitation,
  findInvitation,
  invitationProblem,
  isInvited,
  pendingInvitations,
  resendInvitation,
  reviewInvitation,
  revokeInvitation,
  sendInvitation,
  spaceInvitations,
} = await import('./invitations.ts')
const { changeStatus, createSpace, removeMember } = await import('./manage.ts')
const manager = await createMember(db, 'admin', { manager: true })

const spacesOf = async (userId) => {
  const { rows } = await db.$client.query(
    'SELECT "organizationId" AS space, side, role, "canConnect" FROM member WHERE "userId" = $1 ORDER BY "createdAt"',
    [userId]
  )
  return rows
}
const accountOf = async (email) => {
  const { rows } = await db.$client.query('SELECT id FROM "user" WHERE email = $1', [email])
  return rows.at(0)?.id
}
const sent = async (mail, email) => {
  const message = await mail.receive(email)
  const token = invitationToken(message.text)
  return { ...message, token, invitation: await findInvitation(token) }
}
const send = async (mail, inviter, draft) => {
  const { delivered, email } = await sendInvitation(inviter, { canConnect: true, ...draft })
  assert.equal(delivered, true)
  return await sent(mail, email)
}
const followedBy = async (handle) => {
  const { follows } = await team.as(handle).inbox.follows()
  return follows.flatMap(({ channel }) => channel ?? []).toSorted()
}
const problemOf = async (token) => invitationProblem(await findInvitation(token))

test('shared spaces use the chosen name and remain distinct from Internal', () => {
  assert.equal(spaceTitle({ id: 'a', name: 'Aurora' }), 'Aurora')
  assert.equal(spaceTitle({ id: 'internal', name: 'Internal' }), 'Internal')
  assert.equal(spaceTitle({ id: 'b', name: 'Internal' }), 'Internal · Shared')
})

test('a sign-in handoff only accepts a known space and message identifier', () => {
  const slug = `s-${'a'.repeat(24)}`
  const target = spaceReturn({ space: slug, message: 'space-123' })
  assert.equal(target.href, `/spaces/${slug}/open/space-123`)
  assert.equal(target.query, `space=${slug}&message=space-123`)
  assert.deepEqual(spaceReturn({ space: slug, agents: '1' }), {
    space: slug,
    href: `/settings/agents?space=${slug}`,
    query: `space=${slug}&agents=1`,
  })
  assert.equal(spaceReturn({ space: slug, agents: 'https://example.test/' }).href, `/spaces/${slug}/c/general`)
  assert.deepEqual(spaceReturn({ space: INTERNAL, message: 'space-123' }), {
    space: INTERNAL,
    href: '/spaces/internal/open/space-123',
    query: 'space=internal&message=space-123',
  })
  assert.equal(spaceReturn({ space: INTERNAL, agents: '1' }).href, '/settings/agents?space=internal')
  for (const unsafe of ['//example.com', '/spaces/other', '../hello', [slug], `${slug}?x=5`]) {
    assert.equal(spaceReturn({ space: unsafe }), null)
    assert.equal(spaceReturn({ space: slug, message: unsafe }).href, `/spaces/${slug}/c/general`)
  }
})

test('the email says who invites, where, on which side and why, and its token is never stored', async (t) => {
  const mail = await captureMail(t)
  const { studio, path } = await createPilot(db, 'Letter', 'olivia', 'piero')
  const { subject, text, token, invitation } = await send(mail, studio.userId, {
    space: path,
    email: ' Dina@Example.test',
    side: 'client',
    canConnect: false,
  })
  assert.equal(subject, 'olivia invites you to Letter on T-Board')
  assert.match(text, /olivia Test invites you to Letter as Client\./u)
  assert.match(text, /Let's check the shared drafts\./u)
  const { rows } = await db.$client.query('SELECT * FROM invitation')
  assert.ok(!JSON.stringify(rows).includes(token))
  const { id, expiresAt, space, ...details } = invitation
  assert.deepEqual(details, {
    email: 'dina@example.test',
    side: 'client',
    manager: false,
    canConnect: false,
    inviter: { firstName: 'olivia', lastName: 'Test' },
    state: 'open',
  })
  assert.equal(space.path, path)
  assert.ok(expiresAt > new Date(Date.now() + 6 * 24 * 60 * 60 * 1000))
  assert.equal(await isInvited(token, 'DINA@example.test'), true)
  assert.equal(await isInvited(token, 'other@example.test'), false)
  assert.equal(await isInvited(id, 'dina@example.test'), false)
})

test('a new person enters only the space of the invitation, and only by confirming', async (t) => {
  const mail = await captureMail(t)
  const { studio, space, path } = await createPilot(db, 'Coral', 'ugo', 'lia')
  const drafts = [
    { email: 'new-client@example.test', space: path, side: 'client', canConnect: false },
    { email: 'new-team@example.test', space: path, side: 'team' },
  ]
  await Array.fromAsync(drafts, async (draft) => {
    const { token, invitation } = await send(mail, studio.userId, draft)
    const { status } = await signIn(draft.email, await receiveCode(mail, draft.email, token), token)
    assert.equal(status, 200)
    const userId = await accountOf(draft.email)
    await Promise.all([findInvitation(token), pendingInvitations(userId)])
    assert.deepEqual(await spacesOf(userId), [])
    assert.deepEqual(await acceptInvitation(userId, invitation.id), { space: path, joined: true })
    assert.deepEqual(await spacesOf(userId), [{ space: space.id, side: draft.side, role: 'member', canConnect: draft.canConnect ?? true }])
  })
})

test('an existing account enters Internal or another space, on any side, and keeps what it had', async (t) => {
  const mail = await captureMail(t)
  const first = await createPilot(db, 'Aurora', 'livia', 'giulia')
  const second = await createPilot(db, 'Borealis', 'mario', 'alba')
  const { userId } = first.customer
  const had = await spacesOf(userId)
  const inInternal = await send(mail, manager, { space: INTERNAL, email: 'giulia@example.test', side: 'client' })
  assert.equal(inInternal.subject, 'admin invites you to Internal on T-Board')
  assert.match(inInternal.text, /invites you to Internal as Team\.\s+Day-to-day team work/u)
  const asTeam = await send(mail, second.studio.userId, { space: second.path, email: 'giulia@example.test', side: 'team' })
  const offered = await pendingInvitations(userId)
  assert.deepEqual(
    offered.map(({ space }) => space.path),
    [second.path, INTERNAL]
  )
  assert.deepEqual(await spacesOf(userId), had)

  assert.deepEqual(await acceptInvitation(userId, asTeam.invitation.id), { space: second.path, joined: true })
  const teamWithoutInternal = [...had, { space: second.space.id, side: 'team', role: 'member', canConnect: true }]
  assert.deepEqual(await spacesOf(userId), teamWithoutInternal)
  assert.deepEqual(await acceptInvitation(userId, inInternal.invitation.id), { space: INTERNAL, joined: true })
  assert.deepEqual(await spacesOf(userId), [...teamWithoutInternal, { space: INTERNAL, side: 'team', role: 'member', canConnect: true }])
  assert.deepEqual(await pendingInvitations(userId), [])
})

test('only the invited person can accept, and accepting twice opens the space again', async (t) => {
  const mail = await captureMail(t)
  const { studio, customer, space, path } = await createPilot(db, 'Doric', 'nino', 'eva')
  const guest = await createMember(db, 'gaia', { internal: false })
  const { token, invitation } = await send(mail, studio.userId, { space: path, email: 'gaia@example.test', side: 'client' })
  await Array.fromAsync([studio.userId, customer.userId, manager], async (other) => {
    const before = await spacesOf(other)
    assert.deepEqual(await pendingInvitations(other), [])
    await assert.rejects(acceptInvitation(other, invitation.id), /Invitation not found/u)
    assert.deepEqual(await spacesOf(other), before)
  })
  const accepted = await Promise.all([acceptInvitation(guest, invitation.id), acceptInvitation(guest, invitation.id)])
  assert.deepEqual(
    accepted.map((entry) => entry.space),
    [path, path]
  )
  assert.equal(accepted.filter(({ joined }) => joined).length, 1)
  assert.deepEqual(await spacesOf(guest), [{ space: space.id, side: 'client', role: 'member', canConnect: true }])
  const { state } = await findInvitation(token)
  assert.equal(state, 'accepted')
  assert.equal(await problemOf(token), null)
  assert.equal(await isInvited(token, 'gaia@example.test'), false)
  await assert.rejects(revokeInvitation(studio.userId, path, invitation.id), /no longer pending/u)

  await changeStatus(studio.userId, path, 'paused')
  assert.equal(await problemOf(token), 'Doric is suspended.')
  await changeStatus(studio.userId, path, 'active')
  await removeMember(studio.userId, path, guest)
  assert.equal(await problemOf(token), 'The invitation to Doric is no longer valid. Ask nino to send another one.')
  await assert.rejects(acceptInvitation(guest, invitation.id), /no longer valid/u)
  assert.deepEqual(await spacesOf(guest), [])
})

test('a link that does not work says why, and never lets anyone in', async (t) => {
  const mail = await captureMail(t)
  const { studio, space, path } = await createPilot(db, 'Egadi', 'sofia', 'remo')
  const email = 'vera@example.test'
  const guest = await createMember(db, 'vera', { internal: false })
  const ended = 'The invitation to Egadi is no longer valid. Ask sofia to send another one.'
  const refused = async ({ token, invitation }, problem) => {
    assert.equal(await problemOf(token), problem)
    assert.equal(await isInvited(token, email), false)
    assert.deepEqual(await pendingInvitations(guest), [])
    await assert.rejects(acceptInvitation(guest, invitation.id), { message: problem })
    assert.deepEqual(await spacesOf(guest), [])
  }
  const invite = async () => await send(mail, studio.userId, { space: path, email, side: 'client' })

  assert.equal(await findInvitation('another-link'), null)
  const revoked = await invite()
  await revokeInvitation(studio.userId, path, revoked.invitation.id)
  await refused(revoked, ended)

  const expired = await invite()
  await expireInvitation(db, email)
  await refused(expired, ended)

  assert.deepEqual(await resendInvitation(studio.userId, path, expired.invitation.id), { delivered: true, email, space: 'Egadi' })
  const latest = await sent(mail, email)
  assert.equal(await problemOf(expired.token), 'There is a newer invitation. Open the latest email.')
  await assert.rejects(acceptInvitation(guest, expired.invitation.id), /newer invitation/u)
  assert.equal(latest.invitation.state, 'open')

  await changeStatus(studio.userId, path, 'paused')
  await refused(latest, 'Egadi is suspended.')
  await changeStatus(studio.userId, path, 'active')
  assert.equal(await problemOf(latest.token), null)
  await suspend(db, guest)
  await assert.rejects(acceptInvitation(guest, latest.invitation.id), /Invitation not found/u)
  await reinstate(db, guest)

  await changeStatus(studio.userId, path, 'archived')
  await changeStatus(studio.userId, path, 'active')
  await refused(latest, ended)
  const last = await invite()
  assert.deepEqual(await acceptInvitation(guest, last.invitation.id), { space: path, joined: true })
  assert.deepEqual(await spacesOf(guest), [{ space: space.id, side: 'client', role: 'member', canConnect: true }])
})

test('the summary names what the person will see and refuses before anything is sent', async (t) => {
  const mail = await captureMail(t)
  const { studio, customer, path } = await createPilot(db, 'Favignana', 'tito', 'ines')
  await makePrivate(db, 'confidential', manager)
  await archiveChannel(db, 'old')
  const internal = await reviewInvitation(manager, { space: INTERNAL, email: 'Luca@example.test', canConnect: true })
  assert.deepEqual([internal.email, internal.side, internal.channels], ['luca@example.test', 'team', ['copy', 'general']])
  const shared = await reviewInvitation(studio.userId, { space: path, email: 'luca@example.test', side: 'client', canConnect: true })
  assert.deepEqual([shared.space.name, shared.side, shared.channels], ['Favignana', 'client', ['general']])

  const banned = await createMember(db, 'bruna', { internal: false })
  await suspend(db, banned)
  const draft = await createSpace({ userId: studio.userId, isAdmin: true }, 'Draft', 'Trial')
  const refusals = [
    [studio.userId, { space: path, email: 'invalid', side: 'client' }, /Check the email address/u],
    [studio.userId, { space: path, email: 'luca@example.test' }, /as Team or as Client/u],
    [studio.userId, { space: path, email: 'bruna@example.test', side: 'client' }, /This person is suspended from T-Board/u],
    [studio.userId, { space: path, email: 'INES@example.test', side: 'team' }, /already part of the space/u],
    [studio.userId, { space: draft, email: 'luca@example.test', side: 'client' }, /activate the space first/u],
    [studio.userId, { space: INTERNAL, email: 'luca@example.test' }, /activate the space first/u],
    [customer.userId, { space: path, email: 'luca@example.test', side: 'client' }, /activate the space first/u],
  ]
  await Array.fromAsync(refusals, async ([userId, values, message]) => {
    await assert.rejects(reviewInvitation(userId, { canConnect: true, ...values }), message)
    await assert.rejects(sendInvitation(userId, { canConnect: true, ...values }), message)
  })
  assert.equal(await mail.count(), 0)
  const { rowCount } = await db.$client.query(`SELECT 1 FROM invitation WHERE email = 'luca@example.test'`)
  assert.equal(rowCount, 0)
})

test('an unconfirmed send can be repeated, and the new link replaces only those of its own space', async (t) => {
  const mail = await captureMail(t)
  const rejected = await mailbox(t, { allowlist: [] })
  const a = await createPilot(db, 'First', 'contact', 'sara')
  const b = await createPilot(db, 'Second', 'marco', 'flavia')
  const email = 'guest@example.test'
  const listed = async ({ space }) => {
    const invitations = await spaceInvitations(space.id)
    return invitations.map(({ status, sentAt }) => ({ status, sent: sentAt !== null }))
  }
  const elsewhere = await send(mail, b.studio.userId, { space: b.path, email, side: 'team' })
  Object.assign(process.env, rejected.env)
  try {
    t.mock.method(console, 'error', () => {})
    const { delivered } = await sendInvitation(a.studio.userId, { space: a.path, email, side: 'client', canConnect: false })
    assert.equal(delivered, false)
  } finally {
    Object.assign(process.env, mail.env)
  }
  assert.equal(await rejected.count(), 0)
  assert.deepEqual(await listed(a), [{ status: 'pending', sent: false }])
  const [unsent] = await spaceInvitations(a.space.id)
  await assert.rejects(resendInvitation(b.studio.userId, b.path, unsent.id), /Invitation not found/u)
  await assert.rejects(resendInvitation(b.studio.userId, a.path, unsent.id), /Invitation not found/u)
  const { delivered: resent } = await resendInvitation(a.studio.userId, a.path, unsent.id)
  assert.equal(resent, true)
  const { invitation } = await sent(mail, email)
  assert.deepEqual([invitation.space.path, invitation.side, invitation.canConnect], [a.path, 'client', false])
  assert.deepEqual(await listed(a), [{ status: 'pending', sent: true }])
  assert.deepEqual(await listed(b), [{ status: 'pending', sent: true }])
  assert.equal(await problemOf(elsewhere.token), null)
  assert.equal(await accountOf(email), undefined)
})

test('accepting an invitation follows #general of that space only, with or without a profile', async (t) => {
  const { acceptInvite, setSpaceStatus } = await import('./actions.ts')
  const { completeOnboarding } = await import('../../app/onboarding/actions.ts')
  const mail = await captureMail(t)
  const { studio, path } = await createPilot(db, 'Gargano', 'dario', 'silvana')
  const elsewhere = await createPilot(db, 'Murgia', 'aldo', 'pina')
  const accept = async (userId, { id }) => {
    await redirected(actingAs(t, userId, async () => await acceptInvite({ invitation: id })))
  }
  const known = await createMember(db, 'teresa', { internal: false })
  const invited = await send(mail, studio.userId, { space: path, email: 'teresa@example.test', side: 'client' })
  await send(mail, elsewhere.studio.userId, { space: elsewhere.path, email: 'teresa@example.test', side: 'client' })
  await accept(known, invited.invitation)
  assert.deepEqual(await followedBy('teresa'), [path])

  const email = 'new@example.test'
  const toGargano = await send(mail, studio.userId, { space: path, email, side: 'team' })
  const toInternal = await send(mail, manager, { space: INTERNAL, email })
  await signIn(email, await receiveCode(mail, email, toGargano.token), toGargano.token)
  const unknown = await accountOf(email)
  await accept(unknown, toGargano.invitation)
  await accept(unknown, toInternal.invitation)
  const profile = new FormData()
  for (const [field, value] of Object.entries({ firstName: 'Newcomer', lastName: 'Arrival', handle: 'newcomer' })) {
    profile.set(field, value)
  }
  await redirected(actingAs(t, unknown, async () => await completeOnboarding({ space: path }, profile)))
  assert.deepEqual(await followedBy('newcomer'), ['general', path].toSorted())

  const draft = await createSpace({ userId: studio.userId, isAdmin: true }, 'Salento', 'Trial')
  const change = async (status) => await actingAs(t, studio.userId, async () => await setSpaceStatus({ space: draft, status }))
  assert.deepEqual(await followedBy('dario'), [])
  await change('active')
  assert.deepEqual(await followedBy('dario'), [draft])
  await team.as('dario').inbox.unfollow({ channel: draft })
  await change('paused')
  await change('active')
  assert.deepEqual(await followedBy('dario'), [])
})

test('accepting twice does not follow again', async (t) => {
  const { acceptInvite } = await import('./actions.ts')
  const mail = await captureMail(t)
  const { studio, path } = await createPilot(db, 'Cilento', 'renzo', 'lucilla')
  const userId = await createMember(db, 'fosca', { internal: false })
  const { invitation } = await send(mail, studio.userId, { space: path, email: 'fosca@example.test', side: 'client' })
  const accept = async () => {
    await redirected(actingAs(t, userId, async () => await acceptInvite({ invitation: invitation.id })))
  }
  await accept()
  assert.deepEqual(await followedBy('fosca'), [path])
  await team.as('fosca').inbox.unfollow({ channel: path })
  await accept()
  assert.deepEqual(await followedBy('fosca'), [])
})

test('inline space creation activates a new shared space for the administrator and refuses non-administrators', async (t) => {
  const { createActiveSpace } = await import('./actions.ts')
  const regular = await createMember(db, 'carlo')
  const form = new FormData()
  form.set('name', 'Selene')
  form.set('purpose', 'Review of the catalog')
  const refused = await actingAs(t, regular, async () => await createActiveSpace(form))
  assert.equal(refused.ok, false)
  const created = await actingAs(t, manager, async () => await createActiveSpace(form))
  assert.equal(created.ok, true)
  assert.equal(created.space.name, 'Selene')
  assert.equal(created.space.side, 'team')
  assert.match(created.space.path, /^s-[a-f0-9]{24}$/u)
  const reviewed = await reviewInvitation(manager, {
    space: created.space.path,
    email: 'guest-selene@example.test',
    side: 'client',
    canConnect: true,
  })
  assert.deepEqual([reviewed.space.name, reviewed.channels], ['Selene', ['general']])
  const followed = await followedBy('admin')
  assert.ok(followed.includes(created.space.path))
})

test('Better Auth offers no other way into a space', async () => {
  await Array.fromAsync(
    ['organization/create', 'organization/accept-invitation', 'organization/set-active', 'organization/invite-member'],
    async (endpoint) => {
      const { status } = await postAuth(endpoint, {})
      assert.equal(status, 404, endpoint)
    }
  )
})
