import assert from 'node:assert/strict'
import { test } from 'node:test'

import { link } from '../../lib/testing/web/space-fixtures.mjs'
import { createMember } from '../../lib/testing/workspace.mjs'
import { db, production, visible, workspace } from './helpers.mjs'

test('visitors sign in, clients and non-admins stay out, the admin changes access', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t)
  await createMember(db, 'client', { internal: false })

  const visitor = await app.openPage()
  await visitor.clock.install()
  await visitor.goto('/spaces/internal/c/general')
  await visitor.waitForURL((url) => url.pathname === '/sign-in')
  const send = visitor.getByRole('button', { name: 'Send code', exact: true })
  await send.waitFor()

  const client = await app.openPage()
  if (production) {
    await t.test('one visitor reaches the code limit and sees the retry countdown, other visitors can still sign in', async () => {
      const path = '/api/auth/email-otp/send-verification-otp'
      const email = 'visitor@example.test'
      const request = async (page) => {
        const response = await page.request.post(path, { data: { email, type: 'sign-in' }, headers: { origin: app.origin } })
        assert.equal(response.status(), 200)
      }
      await Array.fromAsync({ length: 3 }, async () => {
        await request(visitor)
      })
      await visitor.locator('#email').fill(email)
      const [limited] = await Promise.all([visitor.waitForResponse((response) => response.url().endsWith(path)), send.click()])
      assert.equal(limited.status(), 429)
      const retry = Number(limited.headers()['retry-after'])
      assert.ok(retry > 0)
      assert.equal(retry, Number(limited.headers()['x-retry-after']))
      const countdown = visitor.getByRole('button', { name: /Try again in \d+ s/u })
      assert.ok(await countdown.isDisabled())
      await visitor.clock.fastForward((retry + 1) * 1000)
      assert.ok(await send.isEnabled())
      await request(client)
    })
  }
  await client.goto('/sign-in')
  await app.enterCode(client, 'client')
  await client.waitForURL((url) => url.pathname === '/spaces')
  await client.goto('/spaces/internal/c/general')
  await visible(client.getByRole('heading', { name: 'Page unavailable', exact: true })).waitFor()

  const elisa = await app.signIn('elisa')
  await visible(link(elisa, 'general')).first().waitFor()
  assert.equal(await link(elisa, 'Access').count(), 0)
  await elisa.goto('/spaces/internal/access')
  await visible(elisa.getByText('This page is not available.', { exact: true })).waitFor()
  await elisa.goto('/admin')
  await elisa.getByRole('heading', { name: 'Page unavailable' }).waitFor()
  assert.equal(await elisa.getByRole('heading', { name: /^Account/u }).count(), 0)

  await elisa.goto('/spaces/internal/c/general/conversation/missing-thread')
  await visible(elisa.getByRole('region', { name: 'Conversation' }).getByText('Conversation not available.'))
    .first()
    .waitFor()

  const giulia = await app.signIn('giulia')
  await giulia.goto('/admin')
  await giulia.evaluate(() => {
    window.sameDocument = true
  })
  const row = giulia.getByRole('listitem').filter({ hasText: 'elisa@example.test' })
  await row.getByRole('button', { name: 'Suspend', exact: true }).click()
  const dialog = giulia.getByRole('dialog', { name: 'Suspend elisa?' })
  await dialog.getByText(/Ends active sessions now/u).waitFor()
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await row.getByText('Suspended', { exact: true }).count(), 0)
  await row.getByRole('button', { name: 'Suspend', exact: true }).click()
  await dialog.getByRole('button', { name: 'Suspend account', exact: true }).click()
  await row.getByText('Suspended', { exact: true }).waitFor()
  await row.getByRole('button', { name: 'Reactivate', exact: true }).click()
  await row.getByRole('button', { name: 'Suspend', exact: true }).waitFor()
  assert.equal(await row.getByText('Suspended', { exact: true }).count(), 0)
  assert.equal(await giulia.evaluate(() => window.sameDocument), true)
  assert.deepEqual(app.errors, [])
})
