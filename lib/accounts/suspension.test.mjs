import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, test } from 'node:test'
import { testDatabase } from '../testing/database.mjs'

process.env.RESEND_API_KEY = ''
process.env.BETTER_AUTH_SECRET = randomBytes(32).toString('hex')
process.env.NODE_ENV = 'test'
process.env.VERCEL_ENV = 'test'
process.env.BETTER_AUTH_URL = 'https://board.example.test'
process.env.ADMIN_EMAIL = 'admin@example.test'

const { db, skip } = await testDatabase()
let appPool
after(() => appPool?.end())

async function signIn(auth, email, password) {
  const origin = process.env.BETTER_AUTH_URL
  return auth.handler(new Request(`${origin}/api/auth/sign-in/email`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  }))
}

test('a suspended account cannot sign in and loses its sessions until reactivated', { skip }, async () => {
  appPool = (await import('../db/index.ts')).pool
  const { auth, setSuspended } = await import('../auth.ts')
  const email = 'mara@example.test'
  const password = 'a-passphrase-for-this-test'
  const hash = await (await auth.$context).password.hash(password)
  await db.query(`insert into "user" (id, name, email, "emailVerified") values ('mara', 'Mara', $1, true)`, [email])
  await db.query(`insert into account (id, "accountId", "providerId", "userId", password) values ('mara-credential', 'mara', 'credential', 'mara', $1)`, [hash])

  assert.equal((await signIn(auth, email, password)).status, 200)
  await setSuspended('mara', true)
  assert.equal((await db.query(`select count(*)::int as n from session where "userId" = 'mara'`)).rows[0].n, 0)
  const refused = await signIn(auth, email, password)
  assert.equal(refused.status, 403)
  assert.equal((await refused.json()).code, 'ACCOUNT_SUSPENDED')
  assert.equal((await db.query(`select count(*)::int as n from session where "userId" = 'mara'`)).rows[0].n, 0)

  await setSuspended('mara', false)
  assert.equal((await signIn(auth, email, password)).status, 200)
})
