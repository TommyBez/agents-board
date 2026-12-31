import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { setTimeout as timeout } from 'node:timers/promises'

import { INTERNAL } from '../spaces/identity.ts'
import { testDatabase } from '../testing/database.mjs'
import { isolateProcess } from '../testing/environment.mjs'
import { mailbox } from '../testing/resend.mjs'
import { captureMail, invitationToken, receiveCode, requestCode, signIn } from '../testing/sign-in.mjs'
import { ageInviteRequests, endAdminAccessCooldown, expireInvitation } from '../testing/time.mjs'
import { createMember, deleteAccount, suspend } from '../testing/workspace.mjs'

isolateProcess({ origin: 'https://board.example.test' })
const { db } = await testDatabase()
const invitations = await import('../spaces/invitations.ts')
const { rejectRequest, requestInvite } = await import('./invite-requests.ts')
const { suggestedName } = await import('./profiles.ts')
const { pendingRequests } = await import('../admin.ts')
const { pool } = await import('../db/index.ts')
after(async () => {
  await pool.end()
})

const pat = await createMember(db, 'pat', { manager: true })

const received = async (mail, email) => {
  const { text } = await mail.receive(email)
  const token = invitationToken(text)
  return { token, invitation: await invitations.findInvitation(token) }
}
const invite = async (mail, email) => {
  const { delivered } = await invitations.sendInvitation(pat, { space: INTERNAL, email, canConnect: true })
  assert.equal(delivered, true)
  return await received(mail, email)
}
const requested = async () => {
  const requests = await pendingRequests()
  return requests.map(({ email }) => email)
}
const accountsWith = async (email) => {
  const { rows } = await db.$client.query('SELECT id, "emailVerified" AS verified FROM "user" WHERE email = $1', [email])
  return rows
}
const internalMembers = async () => {
  const { rows } = await db.$client.query(
    `SELECT u.email, m.role FROM member m JOIN "user" u ON u.id = m."userId" WHERE m."organizationId" = 'internal' ORDER BY u.email`
  )
  return rows
}

test('a request leaves the list only when its invitation is sent, and its name reaches the profile', async (t) => {
  const mail = await captureMail(t)
  const email = 'lin@example.test'
  assert.deepEqual(await requestInvite({ email, name: 'Lin Bianchi', note: 'Aurora, the copy' }), { ok: true })
  assert.deepEqual(await requestInvite({ email: 'LIN@example.test', name: 'Lin', note: '' }), { ok: true })
  assert.equal(await mail.count(), 1)
  const [{ id: request, note }] = await pendingRequests()
  assert.equal(note, 'Aurora, the copy')

  t.mock.method(console, 'error', () => {})
  const rejected = await mailbox(t, { allowlist: [] })
  Object.assign(process.env, rejected.env)
  try {
    const { delivered } = await invitations.sendInvitation(pat, { space: INTERNAL, email, canConnect: true, request })
    assert.equal(delivered, false)
  } finally {
    Object.assign(process.env, mail.env)
  }
  assert.deepEqual(await requested(), [email])
  const [unsent] = await invitations.spaceInvitations(INTERNAL)
  const { delivered: resent } = await invitations.resendInvitation(pat, INTERNAL, unsent.id)
  assert.equal(resent, true)
  assert.deepEqual(await requested(), [])

  const { token, invitation } = await received(mail, email)
  const { status } = await signIn(email, await receiveCode(mail, email, token), token)
  assert.equal(status, 200)
  const [{ id }] = await accountsWith(email)
  await invitations.acceptInvitation(id, invitation.id)
  assert.equal(await suggestedName(id), 'Lin Bianchi')
})

test('approving a request binds the invitation to that pending request email and keeps resends working', async (t) => {
  const mail = await captureMail(t)
  const email = 'marta@example.test'
  assert.deepEqual(await requestInvite({ email, name: 'Marta Neri', note: 'Campaign' }), { ok: true })
  const pending = await pendingRequests()
  const { id: request } = pending.find((row) => row.email === email)

  await assert.rejects(
    invitations.reviewInvitation(pat, { space: INTERNAL, email: 'other@example.test', canConnect: true, request }),
    /does not match the invitation request/u
  )
  await assert.rejects(
    invitations.sendInvitation(pat, { space: INTERNAL, email: 'other@example.test', canConnect: true, request }),
    /does not match the invitation request/u
  )
  await assert.rejects(
    invitations.reviewInvitation(pat, { space: INTERNAL, email, canConnect: true, request: 'missing-request' }),
    /Request not found or already handled/u
  )
  const stillPending = await pendingRequests()
  assert.equal(
    stillPending.some((row) => row.id === request),
    true
  )

  const reviewed = await invitations.reviewInvitation(pat, { space: INTERNAL, email: 'MARTA@example.test', canConnect: true, request })
  assert.equal(reviewed.email, email)
  const { delivered } = await invitations.sendInvitation(pat, { space: INTERNAL, email: 'MARTA@example.test', canConnect: true, request })
  assert.equal(delivered, true)
  await received(mail, email)
  const afterApproval = await pendingRequests()
  assert.equal(
    afterApproval.some((row) => row.id === request),
    false
  )

  await assert.rejects(
    invitations.reviewInvitation(pat, { space: INTERNAL, email, canConnect: true, request }),
    /Request not found or already handled/u
  )
  await assert.rejects(
    invitations.sendInvitation(pat, { space: INTERNAL, email, canConnect: true, request }),
    /Request not found or already handled/u
  )

  const listed = await invitations.spaceInvitations(INTERNAL)
  const sentInvite = listed.find((row) => row.email === email)
  const { delivered: resent } = await invitations.resendInvitation(pat, INTERNAL, sentInvite.id)
  assert.equal(resent, true)
  const { token, invitation } = await received(mail, email)
  const { status } = await signIn(email, await receiveCode(mail, email, token), token)
  assert.equal(status, 200)
  const [{ id }] = await accountsWith(email)
  await invitations.acceptInvitation(id, invitation.id)
  assert.equal(await suggestedName(id), 'Marta Neri')

  assert.deepEqual(await requestInvite({ email: 'declined@example.test', name: 'Rina', note: '' }), { ok: true })
  const waiting = await pendingRequests()
  const { id: rejectedId } = waiting.find((row) => row.email === 'declined@example.test')
  assert.equal(await rejectRequest(rejectedId), true)
  await assert.rejects(
    invitations.sendInvitation(pat, { space: INTERNAL, email: 'declined@example.test', canConnect: true, request: rejectedId }),
    /Request not found or already handled/u
  )
})

test('a person who already has an account can ask too, and a rejected request sends nothing', async (t) => {
  const mail = await captureMail(t)
  await createMember(db, 'noa', { internal: false })
  assert.deepEqual(await requestInvite({ email: 'noa@example.test', name: 'Noa', note: '' }), { ok: true })
  assert.deepEqual(await requested(), ['noa@example.test'])
  const [{ id }] = await pendingRequests()
  assert.equal(await rejectRequest(id), true)
  assert.equal(await rejectRequest(id), false)
  assert.deepEqual(await requested(), [])
  assert.equal(await mail.count(), 1)
})

test('the first access goes only to the administrator, who becomes the manager of Internal by confirming', async (t) => {
  const mail = await captureMail(t)
  const email = 'admin@example.test'
  const before = await internalMembers()
  await Promise.all([invitations.requestAdminAccess(), invitations.requestAdminAccess()])
  await invitations.requestAdminAccess()
  assert.equal(await mail.count(), 1)
  const first = await received(mail, email)
  const { side, manager, inviter, state, space, expiresAt } = first.invitation
  assert.deepEqual([space.id, side, manager, inviter, state], [INTERNAL, 'team', true, null, 'open'])
  assert.ok(expiresAt <= new Date(Date.now() + 60 * 60 * 1000))
  assert.equal(await invitations.isInvited(first.token, 'pat@example.test'), false)
  await assert.rejects(invitations.acceptInvitation(pat, first.invitation.id), /Invitation not found/u)
  const listed = await invitations.spaceInvitations(INTERNAL)
  assert.ok(!listed.some((row) => row.email === email))

  await endAdminAccessCooldown(db)
  await invitations.requestAdminAccess()
  assert.equal(await mail.count(), 2)
  const second = await received(mail, email)
  const problemOf = async (token) => invitations.invitationProblem(await invitations.findInvitation(token))
  assert.equal(await problemOf(first.token), 'There is a newer invitation. Open the latest email.')
  await expireInvitation(db, email)
  assert.equal(await problemOf(second.token), 'The sign-in link is no longer valid. Ask for another one.')

  await endAdminAccessCooldown(db)
  await invitations.requestAdminAccess()
  const { token, invitation } = await received(mail, email)
  const { status } = await signIn(email, await receiveCode(mail, email, token), token)
  assert.equal(status, 200)
  assert.deepEqual(await internalMembers(), before)
  const [{ id }] = await accountsWith(email)
  assert.deepEqual(await invitations.acceptInvitation(id, invitation.id), { space: INTERNAL, joined: true })
  assert.deepEqual(await internalMembers(), [{ email, role: 'owner' }, ...before])

  await endAdminAccessCooldown(db)
  await invitations.requestAdminAccess()
  assert.equal(await mail.count(), 4)
})

test('an invitation with a sender never makes a manager, not even for the administrator', async (t) => {
  const mail = await captureMail(t)
  const email = 'admin@example.test'
  const [{ id: previous }] = await accountsWith(email)
  await deleteAccount(db, previous)
  const userId = await createMember(db, 'admin', { internal: false })
  const { invitation } = await invite(mail, email)
  assert.equal(invitation.manager, false)
  await invitations.acceptInvitation(userId, invitation.id)
  const members = await internalMembers()
  assert.deepEqual(
    members.find((row) => row.email === email),
    { email, role: 'member' }
  )
})

test('only the invited address can request a code and a revoked invitation cannot create an account', async (t) => {
  const mail = await captureMail(t)
  const email = 'revoked@example.test'
  const { token, invitation } = await invite(mail, email)
  const { status: uninvited } = await requestCode('someone-else@example.test', token)
  assert.equal(uninvited, 400)
  const code = await receiveCode(mail, email, token)
  await invitations.revokeInvitation(pat, INTERNAL, invitation.id)
  const { status: withInvitation } = await signIn(email, code, token)
  assert.equal(withInvitation, 400)
  const { status: withoutInvitation } = await signIn(email, code)
  assert.equal(withoutInvitation, 400)
  assert.deepEqual(await accountsWith(email), [])
  assert.equal(await mail.count(), 2)
})

test('a suspended person cannot sign in through an invitation sent before the suspension', async (t) => {
  const mail = await captureMail(t)
  const email = 'suspended@example.test'
  const { token } = await invite(mail, email)
  const code = await receiveCode(mail, email, token)
  await suspend(db, await createMember(db, 'suspended', { internal: false }))
  const response = await signIn(email, code, token)
  assert.equal(response.status, 403, await response.text())
})

test('a failed account insert leaves the link usable until a signup commits', async (t) => {
  const mail = await captureMail(t)
  const email = 'retry@example.test'
  const { token } = await invite(mail, email)
  await db.$client.query(`ALTER TABLE "user" ADD CONSTRAINT refuse_signup CHECK (email <> 'retry@example.test')`)
  try {
    t.mock.method(console, 'error', () => {})
    const failure = await signIn(email, await receiveCode(mail, email, token), token)
    assert.equal(failure.status, 500)
  } finally {
    await db.$client.query('ALTER TABLE "user" DROP CONSTRAINT refuse_signup')
  }
  const code = await receiveCode(mail, email, token)
  const created = await signIn(email, code, token)
  assert.equal(created.status, 200, await created.text())
  assert.ok(created.headers.get('set-cookie'))
  const [{ verified }] = await accountsWith(email)
  assert.equal(verified, true)
  assert.equal(await invitations.isInvited(token, email), true)
  const { status: reused } = await signIn(email, code, token)
  assert.equal(reused, 400)
})

const blockedInsert = async (deadline) => {
  const { rows } = await db.$client.query(`SELECT pid FROM pg_locks WHERE relation = '"user"'::regclass AND NOT granted`)
  if (rows.length) {
    return
  }
  assert.ok(Date.now() < deadline, 'The first signup should attempt an insert')
  await timeout(10)
  await blockedInsert(deadline)
}

test('two parallel signups create one account, which still has to confirm', async (t) => {
  const mail = await captureMail(t)
  const email = 'parallel@example.test'
  const { token } = await invite(mail, email)
  const code = await receiveCode(mail, email, token)
  const insert = await db.$client.connect()
  const signups = []
  try {
    await insert.query('BEGIN; LOCK TABLE "user" IN SHARE MODE')
    signups.push(signIn(email, code, token))
    await blockedInsert(Date.now() + 10_000)
    signups.push(signIn(email, code, token))
    const loser = await Promise.race([...signups, timeout(10_000, null, { ref: false })])
    assert.ok(loser, 'One signup should be rejected before the winning insert commits')
    assert.equal(loser.status, 400)
  } finally {
    await insert.query('ROLLBACK')
    insert.release()
  }
  const responses = await Promise.all(signups)
  assert.deepEqual(
    responses.map((r) => r.status).toSorted((a, b) => a - b),
    [200, 400]
  )
  const accounts = await accountsWith(email)
  assert.equal(accounts.length, 1)
  const members = await internalMembers()
  assert.ok(!members.some((row) => row.email === email))
})

const ask = async (index) => await requestInvite({ email: `flood-${index}@example.test`, name: '', note: '' })

test('a flood of invite requests is refused until the hour has passed', async (t) => {
  await captureMail(t)
  const askUntilRefused = async (accepted) => {
    if (accepted === 200) {
      return accepted
    }
    const { ok } = await ask(accepted)
    return ok ? askUntilRefused(accepted + 1) : accepted
  }
  const accepted = await askUntilRefused(0)
  assert.ok(accepted > 0)
  assert.deepEqual(await ask('late'), { ok: false, reason: 'busy' })
  await ageInviteRequests(db)
  assert.deepEqual(await ask('late'), { ok: true })
})
