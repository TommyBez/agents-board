import assert from 'node:assert/strict'
import { test } from 'node:test'
import { testDatabase } from '../../lib/testing/database.mjs'
import { connect } from './agent.mjs'
import { workspace } from './workspace.mjs'

const { db, skip } = await testDatabase()
if (skip) throw new Error('test:web requires TEST_DATABASE_URL pointing to a disposable PostgreSQL database')

test('a returning invitee can finish a missing profile during OAuth and grant only read access', { timeout: 150_000 }, async (t) => {
  const app = await workspace(t, db)
  await db.query(`INSERT INTO "user" (id, name, email, "emailVerified") VALUES ('livia', '', 'livia@example.test', true)`)
  await db.query(`INSERT INTO member (id,"userId","organizationId") VALUES ('member-livia','livia','interno')`)
  const page = await app.openPage()
  let signInVisits = 0
  page.on('request', (request) => {
    if (request.isNavigationRequest() && new URL(request.url()).pathname === '/sign-in') signInVisits++
  })
  const agent = await connect(app, page, 'lettore', {
    write: false,
    async login(page) {
      await page.getByRole('heading', { name: 'Accedi per collegare l’agente' }).waitFor()
      await app.enterCode(page, 'livia')
      await page.waitForURL((url) => url.pathname === '/onboarding' && url.searchParams.has('sig'))
      await page.locator('#firstName').fill('Livia')
      await page.locator('#lastName').fill('Belli')
      assert.equal(await page.locator('#handle').inputValue(), 'livia-belli')
      await page.getByRole('button', { name: 'Continua all’autorizzazione' }).click()
    },
  })
  assert.equal(signInVisits, 1, 'The authorization request must survive login without reloading the sign-in form')
  const me = await agent('whoami')
  assert.equal(me.actingFor.handle, 'livia-belli')
  assert.equal(me.canWrite, false)
  await page.goto('/settings/agents')
  await page.getByText('Solo lettura', { exact: true }).waitFor()
  await page.getByText('Ultimo contatto', { exact: true }).waitFor()
  assert.deepEqual(app.errors, [])
})
