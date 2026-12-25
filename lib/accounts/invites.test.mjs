import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as timeout } from 'node:timers/promises'

import { and, eq } from 'drizzle-orm'

import { user } from '../db/schema.ts'
import { captureMail, receiveCode, requestCode, signIn } from '../testing/sign-in.mjs'
import { ageInviteRequests, endInviteCooldown, expireInvite } from '../testing/time.mjs'
import { createMember, testWorkspace } from '../testing/workspace.mjs'

const { db } = await testWorkspace({ origin: 'https://board.example.test' })
const { listInvites, pendingRequests } = await import('../admin.ts')
const { findInvitation, isInvited } = await import('./invitations.ts')
const { approveRequest, requestInvite } = await import('./invite-requests.ts')
const { acceptWorkspaceInvitation, inviteByEmail, requestAdminAccess, resendInvite, revokeInvite } =
  await import('./workspace-invitations.ts')

const pat = { userId: await createMember(db, 'pat'), firstName: 'pat', lastName: 'Test' }

const deliveredToken = async (mail, email) => {
  const { text } = await mail.receive(email)
  const token = text.match(/\/sign-up\?invite=(?<token>[^\s]+)/u)?.groups.token
  assert.ok(token, 'The last email should contain a signup link')
  assert.match(text, /\d{4}.*\d{2}:\d{2} \(ora italiana\)/u)
  return token
}

const invite = async (mail, email) => {
  await inviteByEmail(email, pat)
  return await deliveredToken(mail, email)
}

const invitesTo = async (email) => {
  const listed = await listInvites()
  return listed.filter((row) => row.email === email)
}

const statusesOf = async (email) => {
  const invites = await invitesTo(email)
  return invites.map(({ status, sentAt }) => (sentAt ? status : `${status}, unsent`))
}

test('only the invited email can accept a link, once, and accepting it opens Interno', async (t) => {
  const mail = await captureMail(t)
  const email = 'ada@example.test'
  await inviteByEmail('  Ada@Example.test ', pat)
  const token = await deliveredToken(mail, email)
  assert.equal(await isInvited(token, 'ADA@EXAMPLE.TEST'), true)
  const ada = { userId: await createMember(db, 'ada', { internal: false }), email }
  const spaces = async () => {
    const { rows } = await db.$client.query('SELECT "organizationId" FROM member WHERE "userId" = $1', [ada.userId])
    return rows
  }
  assert.equal(await acceptWorkspaceInvitation(token, { userId: 'user-pat', email: 'pat@example.test' }), false)
  assert.equal(await isInvited(token, email), true)
  assert.deepEqual(await spaces(), [])

  const accepted = await Promise.all([acceptWorkspaceInvitation(token, ada), acceptWorkspaceInvitation(token, ada)])
  assert.deepEqual(new Set(accepted), new Set([false, true]))
  assert.equal(await findInvitation(token), null)
  assert.deepEqual(await spaces(), [{ organizationId: 'interno' }])
  await assert.rejects(inviteByEmail(email, pat), { message: 'Esiste già un account con questo indirizzo email.' })
  assert.equal(await mail.count(), 1)
})

test('approval survives a delivery failure, with one unsent invite that can be replaced and revoked', async (t) => {
  const mail = await captureMail(t)
  const email = 'lin@example.test'
  await Array.fromAsync([email, 'LIN@example.test', 'pat@example.test'], async (address) => {
    await requestInvite({ email: address, name: 'Lin', note: '' })
  })
  assert.equal(await mail.count(), 1)
  const pending = async () => {
    const requests = await pendingRequests()
    return requests.filter((row) => row.email === email || row.email === 'pat@example.test')
  }
  const [request, ...others] = await pending()
  assert.equal(request.email, email)
  assert.deepEqual(others, [])

  t.mock.method(console, 'error', () => {})
  const rejected = await captureMail(t, { allowlist: [] })
  await assert.rejects(approveRequest(request.id, pat), { message: /^Invito creato, ma l’email non è partita\. /u })
  Object.assign(process.env, mail.env)
  assert.equal(await rejected.count(), 0)
  assert.equal(await mail.count(), 1)
  await assert.rejects(approveRequest(request.id, pat), { message: 'Richiesta non trovata o già gestita.' })
  assert.deepEqual(await pending(), [])
  const [unsent] = await invitesTo(email)
  assert.deepEqual(await statusesOf(email), ['pending, unsent'])

  await resendInvite(unsent.id, pat)
  const token = await deliveredToken(mail, email)
  assert.equal(await isInvited(token, email), true)
  const [sent] = await invitesTo(email)
  assert.deepEqual(await statusesOf(email), ['pending', 'revoked, unsent'])
  await revokeInvite(sent.id)
  assert.equal(await isInvited(token, email), false)
  assert.deepEqual(await statusesOf(email), ['revoked', 'revoked, unsent'])
})

test('admin access serializes concurrent requests, honors the cooldown and stops once the account exists', async (t) => {
  const mail = await captureMail(t)
  const email = 'admin@example.test'
  await Promise.all([requestAdminAccess(), requestAdminAccess()])
  await requestAdminAccess()
  assert.equal(await mail.count(), 1)
  const first = await deliveredToken(mail, email)
  assert.equal(await isInvited(first, email), true)

  await endInviteCooldown(db, email)
  await requestAdminAccess()
  assert.equal(await mail.count(), 2)
  assert.equal(await findInvitation(first), null)
  const latest = await deliveredToken(mail, email)
  assert.equal(await isInvited(latest, email), true)

  await expireInvite(db, email)
  assert.equal(await isInvited(latest, email), false)
  await endInviteCooldown(db, email)
  await createMember(db, 'admin')
  await requestAdminAccess()
  assert.equal(await mail.count(), 2)
})

test('only the invited address can request a code and a revoked invitation cannot create an account', async (t) => {
  const mail = await captureMail(t)
  const email = 'revoked@example.test'
  const token = await invite(mail, email)
  const { status: uninvited } = await requestCode('someone-else@example.test', token)
  assert.equal(uninvited, 400)
  const code = await receiveCode(mail, email, token)
  assert.equal(await isInvited(token, email), true)
  const [{ id }] = await invitesTo(email)
  await revokeInvite(id)
  assert.partialDeepStrictEqual(await signIn(email, code, token), { status: 400 })
  assert.partialDeepStrictEqual(await signIn(email, code), { status: 400 })
  assert.equal(await db.$count(user, eq(user.email, email)), 0)
  assert.equal(await mail.count(), 2)
})

const failedSignUp = async (t, { mail, email, token }, table, check) => {
  t.mock.method(console, 'error', () => {})
  await db.$client.query(`ALTER TABLE ${table} ADD CONSTRAINT refused CHECK (${check}) NOT VALID`)
  try {
    assert.partialDeepStrictEqual(await signIn(email, await receiveCode(mail, email, token), token), { status: 500 })
  } finally {
    await db.$client.query(`ALTER TABLE ${table} DROP CONSTRAINT refused`)
  }
  assert.equal(await isInvited(token, email), true)
}

test('a failed account insert leaves the original link usable until a signup commits', async (t) => {
  const mail = await captureMail(t)
  const email = 'retry@example.test'
  const token = await invite(mail, email)
  await failedSignUp(t, { mail, email, token }, '"user"', `email <> '${email}'`)
  const code = await receiveCode(mail, email, token)
  const created = await signIn(email, code, token)
  assert.equal(created.status, 200, created.message)
  assert.ok(created.cookie)
  assert.equal(await db.$count(user, and(eq(user.email, email), eq(user.emailVerified, true))), 1)
  assert.deepEqual(await statusesOf(email), ['used'])
  assert.partialDeepStrictEqual(await signIn(email, code, token), { status: 400 })
})

test('an acceptance that fails after the account was created is completed at the next sign-in', async (t) => {
  const mail = await captureMail(t)
  const email = 'resume@example.test'
  const token = await invite(mail, email)
  const account = async () => {
    const { rows } = await db.$client.query(
      `SELECT u.id, m."organizationId" AS space, (SELECT count(*)::int FROM session s WHERE s."userId" = u.id) AS sessions
          FROM "user" u LEFT JOIN member m ON m."userId" = u.id WHERE u.email = $1`,
      [email]
    )
    return rows
  }
  await failedSignUp(t, { mail, email, token }, 'member', `"organizationId" <> 'interno'`)
  const [created] = await account()
  assert.deepEqual(created, { id: created.id, space: null, sessions: 0 })

  assert.partialDeepStrictEqual(await signIn(email, await receiveCode(mail, email, token), token), { status: 200 })
  assert.deepEqual(await account(), [{ id: created.id, space: 'interno', sessions: 1 }])
  assert.deepEqual(await statusesOf(email), ['used'])
})

const blockedInsert = async () => {
  const { rowCount } = await db.$client.query(`SELECT pid FROM pg_locks WHERE relation = '"user"'::regclass AND NOT granted`)
  assert.ok(rowCount, 'The first signup should attempt an insert')
}

test('only one of two parallel signups succeeds and the invitation is used once', async (t) => {
  const mail = await captureMail(t)
  const email = 'parallel@example.test'
  const token = await invite(mail, email)
  const code = await receiveCode(mail, email, token)
  const insert = await db.$client.connect()
  const signups = []
  try {
    await insert.query('BEGIN; LOCK TABLE "user" IN SHARE MODE')
    signups.push(signIn(email, code, token))
    await t.waitFor(blockedInsert, { interval: 10, timeout: 10_000 })
    signups.push(signIn(email, code, token))
    const loser = await Promise.race([...signups, timeout(10_000, null, { ref: false })])
    assert.equal(loser?.status, 400, 'One signup should be rejected before the winning insert commits')
  } finally {
    await insert.query('ROLLBACK')
    insert.release()
  }
  const responses = await Promise.all(signups)
  assert.deepEqual(new Set(responses.map(({ status }) => status)), new Set([200, 400]))
  assert.equal(await isInvited(token, email), false)
})

const ask = async (index) => {
  await requestInvite({ email: `flood-${index}@example.test`, name: '', note: '' })
}

test('a flood of invite requests is refused until the hour has passed', async (t) => {
  await captureMail(t)
  const refusal = { message: 'Stiamo ricevendo molte richieste. Riprova più tardi.' }
  await ask('first')
  await assert.rejects(Array.fromAsync(Array.from({ length: 200 }).keys(), ask), refusal)
  await assert.rejects(ask('late'), refusal)
  await ageInviteRequests(db)
  await ask('late')
})
