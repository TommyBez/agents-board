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

const { db, team } = await testWorkspace({ channels: ['testi', 'riservato', 'vecchio'] })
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

test('shared spaces use the chosen name and remain distinct from Interno', () => {
  assert.equal(spaceTitle({ id: 'a', name: 'Aurora' }), 'Aurora')
  assert.equal(spaceTitle({ id: 'interno', name: 'Interno' }), 'Interno')
  assert.equal(spaceTitle({ id: 'b', name: 'Interno' }), 'Interno · Condiviso')
})

test('a sign-in handoff only accepts a known space and message identifier', () => {
  const spazio = `s-${'a'.repeat(24)}`
  const target = spaceReturn({ spazio, messaggio: 'space-123' })
  assert.equal(target.href, `/spazi/${spazio}/apri/space-123`)
  assert.equal(target.query, `spazio=${spazio}&messaggio=space-123`)
  assert.deepEqual(spaceReturn({ spazio, agenti: '1' }), {
    space: spazio,
    href: `/settings/agents?spazio=${spazio}`,
    query: `spazio=${spazio}&agenti=1`,
  })
  assert.equal(spaceReturn({ spazio, agenti: 'https://example.test/' }).href, `/spazi/${spazio}/c/generale`)
  assert.deepEqual(spaceReturn({ spazio: INTERNAL, messaggio: 'space-123' }), {
    space: INTERNAL,
    href: '/spazi/interno/apri/space-123',
    query: 'spazio=interno&messaggio=space-123',
  })
  assert.equal(spaceReturn({ spazio: INTERNAL, agenti: '1' }).href, '/settings/agents?spazio=interno')
  for (const unsafe of ['//example.com', '/spazi/altro', '../ciao', [spazio], `${spazio}?x=5`]) {
    assert.equal(spaceReturn({ spazio: unsafe }), null)
    assert.equal(spaceReturn({ spazio, messaggio: unsafe }).href, `/spazi/${spazio}/c/generale`)
  }
})

test('the email says who invites, where, on which side and why, and its token is never stored', async (t) => {
  const mail = await captureMail(t)
  const { studio, path } = await createPilot(db, 'Lettera', 'olivia', 'piero')
  const { subject, text, token, invitation } = await send(mail, studio.userId, {
    space: path,
    email: ' Dina@Example.test',
    side: 'client',
    canConnect: false,
  })
  assert.equal(subject, 'olivia ti invita in Lettera su T-Board')
  assert.match(text, /olivia Test ti invita in Lettera come Cliente\./u)
  assert.match(text, /Controlliamo le bozze condivise\./u)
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
  assert.equal(await isInvited(token, 'altra@example.test'), false)
  assert.equal(await isInvited(id, 'dina@example.test'), false)
})

test('a new person enters only the space of the invitation, and only by confirming', async (t) => {
  const mail = await captureMail(t)
  const { studio, space, path } = await createPilot(db, 'Corallo', 'ugo', 'lia')
  const drafts = [
    { email: 'nuova-cliente@example.test', space: path, side: 'client', canConnect: false },
    { email: 'nuova-team@example.test', space: path, side: 'team' },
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

test('an existing account enters Interno or another space, on any side, and keeps what it had', async (t) => {
  const mail = await captureMail(t)
  const first = await createPilot(db, 'Aurora', 'livia', 'giulia')
  const second = await createPilot(db, 'Boreale', 'mario', 'alba')
  const { userId } = first.customer
  const had = await spacesOf(userId)
  const inInterno = await send(mail, manager, { space: INTERNAL, email: 'giulia@example.test', side: 'client' })
  assert.equal(inInterno.subject, 'admin ti invita in Interno su T-Board')
  assert.match(inInterno.text, /ti invita in Interno come Team\.\s+Il lavoro quotidiano del team/u)
  const asTeam = await send(mail, second.studio.userId, { space: second.path, email: 'giulia@example.test', side: 'team' })
  const offered = await pendingInvitations(userId)
  assert.deepEqual(
    offered.map(({ space }) => space.path),
    [second.path, INTERNAL]
  )
  assert.deepEqual(await spacesOf(userId), had)

  assert.deepEqual(await acceptInvitation(userId, asTeam.invitation.id), { space: second.path, joined: true })
  const teamWithoutInterno = [...had, { space: second.space.id, side: 'team', role: 'member', canConnect: true }]
  assert.deepEqual(await spacesOf(userId), teamWithoutInterno)
  assert.deepEqual(await acceptInvitation(userId, inInterno.invitation.id), { space: INTERNAL, joined: true })
  assert.deepEqual(await spacesOf(userId), [...teamWithoutInterno, { space: INTERNAL, side: 'team', role: 'member', canConnect: true }])
  assert.deepEqual(await pendingInvitations(userId), [])
})

test('only the invited person can accept, and accepting twice opens the space again', async (t) => {
  const mail = await captureMail(t)
  const { studio, customer, space, path } = await createPilot(db, 'Dorica', 'nino', 'eva')
  const guest = await createMember(db, 'gaia', { internal: false })
  const { token, invitation } = await send(mail, studio.userId, { space: path, email: 'gaia@example.test', side: 'client' })
  await Array.fromAsync([studio.userId, customer.userId, manager], async (other) => {
    const before = await spacesOf(other)
    assert.deepEqual(await pendingInvitations(other), [])
    await assert.rejects(acceptInvitation(other, invitation.id), /Invito non trovato/u)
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
  await assert.rejects(revokeInvitation(studio.userId, path, invitation.id), /non è più in attesa/u)

  await changeStatus(studio.userId, path, 'paused')
  assert.equal(await problemOf(token), 'Dorica è sospeso.')
  await changeStatus(studio.userId, path, 'active')
  await removeMember(studio.userId, path, guest)
  assert.equal(await problemOf(token), 'L’invito in Dorica non è più valido. Chiedi a nino di inviarne un altro.')
  await assert.rejects(acceptInvitation(guest, invitation.id), /non è più valido/u)
  assert.deepEqual(await spacesOf(guest), [])
})

test('a link that does not work says why, and never lets anyone in', async (t) => {
  const mail = await captureMail(t)
  const { studio, space, path } = await createPilot(db, 'Egadi', 'sofia', 'remo')
  const email = 'vera@example.test'
  const guest = await createMember(db, 'vera', { internal: false })
  const ended = 'L’invito in Egadi non è più valido. Chiedi a sofia di inviarne un altro.'
  const refused = async ({ token, invitation }, problem) => {
    assert.equal(await problemOf(token), problem)
    assert.equal(await isInvited(token, email), false)
    assert.deepEqual(await pendingInvitations(guest), [])
    await assert.rejects(acceptInvitation(guest, invitation.id), { message: problem })
    assert.deepEqual(await spacesOf(guest), [])
  }
  const invite = async () => await send(mail, studio.userId, { space: path, email, side: 'client' })

  assert.equal(await findInvitation('un-altro-link'), null)
  const revoked = await invite()
  await revokeInvitation(studio.userId, path, revoked.invitation.id)
  await refused(revoked, ended)

  const expired = await invite()
  await expireInvitation(db, email)
  await refused(expired, ended)

  assert.deepEqual(await resendInvitation(studio.userId, path, expired.invitation.id), { delivered: true, email, space: 'Egadi' })
  const latest = await sent(mail, email)
  assert.equal(await problemOf(expired.token), 'C’è un invito più recente. Apri l’ultima email.')
  await assert.rejects(acceptInvitation(guest, expired.invitation.id), /più recente/u)
  assert.equal(latest.invitation.state, 'open')

  await changeStatus(studio.userId, path, 'paused')
  await refused(latest, 'Egadi è sospeso.')
  await changeStatus(studio.userId, path, 'active')
  assert.equal(await problemOf(latest.token), null)
  await suspend(db, guest)
  await assert.rejects(acceptInvitation(guest, latest.invitation.id), /Invito non trovato/u)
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
  await makePrivate(db, 'riservato', manager)
  await archiveChannel(db, 'vecchio')
  const interno = await reviewInvitation(manager, { space: INTERNAL, email: 'Luca@example.test', canConnect: true })
  assert.deepEqual([interno.email, interno.side, interno.channels], ['luca@example.test', 'team', ['generale', 'testi']])
  const shared = await reviewInvitation(studio.userId, { space: path, email: 'luca@example.test', side: 'client', canConnect: true })
  assert.deepEqual([shared.space.name, shared.side, shared.channels], ['Favignana', 'client', ['generale']])

  const banned = await createMember(db, 'bruna', { internal: false })
  await suspend(db, banned)
  const draft = await createSpace({ userId: studio.userId, isAdmin: true }, 'Bozza', 'Prova')
  const refusals = [
    [studio.userId, { space: path, email: 'non-valida', side: 'client' }, /Controlla l’indirizzo email/u],
    [studio.userId, { space: path, email: 'luca@example.test' }, /come Team o come Cliente/u],
    [studio.userId, { space: path, email: 'bruna@example.test', side: 'client' }, /Questa persona è sospesa da T-Board/u],
    [studio.userId, { space: path, email: 'INES@example.test', side: 'team' }, /fa già parte dello spazio/u],
    [studio.userId, { space: draft, email: 'luca@example.test', side: 'client' }, /attiva prima lo spazio/u],
    [studio.userId, { space: INTERNAL, email: 'luca@example.test' }, /attiva prima lo spazio/u],
    [customer.userId, { space: path, email: 'luca@example.test', side: 'client' }, /attiva prima lo spazio/u],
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
  const a = await createPilot(db, 'Prima', 'referente', 'sara')
  const b = await createPilot(db, 'Seconda', 'marco', 'flavia')
  const email = 'ospite@example.test'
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
  await assert.rejects(resendInvitation(b.studio.userId, b.path, unsent.id), /Invito non trovato/u)
  await assert.rejects(resendInvitation(b.studio.userId, a.path, unsent.id), /Invito non trovato/u)
  const { delivered: resent } = await resendInvitation(a.studio.userId, a.path, unsent.id)
  assert.equal(resent, true)
  const { invitation } = await sent(mail, email)
  assert.deepEqual([invitation.space.path, invitation.side, invitation.canConnect], [a.path, 'client', false])
  assert.deepEqual(await listed(a), [{ status: 'pending', sent: true }])
  assert.deepEqual(await listed(b), [{ status: 'pending', sent: true }])
  assert.equal(await problemOf(elsewhere.token), null)
  assert.equal(await accountOf(email), undefined)
})

test('accepting an invitation follows #generale of that space only, with or without a profile', async (t) => {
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

  const email = 'nuovo@example.test'
  const toGargano = await send(mail, studio.userId, { space: path, email, side: 'team' })
  const toInterno = await send(mail, manager, { space: INTERNAL, email })
  await signIn(email, await receiveCode(mail, email, toGargano.token), toGargano.token)
  const unknown = await accountOf(email)
  await accept(unknown, toGargano.invitation)
  await accept(unknown, toInterno.invitation)
  const profile = new FormData()
  for (const [field, value] of Object.entries({ firstName: 'Nuovo', lastName: 'Arrivo', handle: 'nuovo' })) {
    profile.set(field, value)
  }
  await redirected(actingAs(t, unknown, async () => await completeOnboarding({ spazio: path }, profile)))
  assert.deepEqual(await followedBy('nuovo'), ['generale', path].toSorted())

  const draft = await createSpace({ userId: studio.userId, isAdmin: true }, 'Salento', 'Prova')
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
  form.set('purpose', 'Revisione del catalogo')
  const refused = await actingAs(t, regular, async () => await createActiveSpace(form))
  assert.equal(refused.ok, false)
  const created = await actingAs(t, manager, async () => await createActiveSpace(form))
  assert.equal(created.ok, true)
  assert.equal(created.space.name, 'Selene')
  assert.equal(created.space.side, 'team')
  assert.match(created.space.path, /^s-[a-f0-9]{24}$/u)
  const reviewed = await reviewInvitation(manager, {
    space: created.space.path,
    email: 'ospite-selene@example.test',
    side: 'client',
    canConnect: true,
  })
  assert.deepEqual([reviewed.space.name, reviewed.channels], ['Selene', ['generale']])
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
