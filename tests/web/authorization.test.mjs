import assert from 'node:assert/strict'
import { test } from 'node:test'

import { link } from '../../lib/testing/web/space-fixtures.mjs'
import { createMember } from '../../lib/testing/workspace.mjs'
import { db, production, visible, workspace } from './helpers.mjs'

test('visitors sign in, clients and non-admins stay out, the admin changes access', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t)
  await createMember(db, 'cliente', { internal: false })

  const visitor = await app.openPage()
  await visitor.clock.install()
  await visitor.goto('/spazi/interno/c/generale')
  await visitor.waitForURL((url) => url.pathname === '/sign-in')
  const send = visitor.getByRole('button', { name: 'Invia il codice', exact: true })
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
      const countdown = visitor.getByRole('button', { name: /Riprova tra \d+ s/u })
      assert.ok(await countdown.isDisabled())
      await visitor.clock.fastForward((retry + 1) * 1000)
      assert.ok(await send.isEnabled())
      await request(client)
    })
  }
  await client.goto('/sign-in')
  await app.enterCode(client, 'cliente')
  await client.waitForURL((url) => url.pathname === '/spazi')
  await client.goto('/spazi/interno/c/generale')
  await visible(client.getByRole('heading', { name: 'Pagina non disponibile', exact: true })).waitFor()

  const elisa = await app.signIn('elisa')
  await visible(link(elisa, 'generale')).first().waitFor()
  assert.equal(await link(elisa, 'Accessi').count(), 0)
  await elisa.goto('/spazi/interno/accessi')
  await visible(elisa.getByText('Questa pagina non è disponibile.', { exact: true })).waitFor()
  await elisa.goto('/admin')
  await elisa.getByRole('heading', { name: 'Pagina non disponibile' }).waitFor()
  assert.equal(await elisa.getByRole('heading', { name: /^Account/u }).count(), 0)

  await elisa.goto('/spazi/interno/c/generale/conversazione/missing-thread')
  await visible(elisa.getByRole('region', { name: 'Conversazione' }).getByText('Conversazione non disponibile.'))
    .first()
    .waitFor()

  const giulia = await app.signIn('giulia')
  await giulia.goto('/admin')
  await giulia.evaluate(() => {
    window.sameDocument = true
  })
  const row = giulia.getByRole('listitem').filter({ hasText: 'elisa@example.test' })
  await row.getByRole('button', { name: 'Sospendi', exact: true }).click()
  const dialog = giulia.getByRole('dialog', { name: 'Sospendere elisa?' })
  await dialog.getByText(/Chiude subito le sessioni attive/u).waitFor()
  await dialog.getByRole('button', { name: 'Annulla', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await row.getByText('Sospeso', { exact: true }).count(), 0)
  await row.getByRole('button', { name: 'Sospendi', exact: true }).click()
  await dialog.getByRole('button', { name: 'Sospendi account', exact: true }).click()
  await row.getByText('Sospeso', { exact: true }).waitFor()
  await row.getByRole('button', { name: 'Riattiva', exact: true }).click()
  await row.getByRole('button', { name: 'Sospendi', exact: true }).waitFor()
  assert.equal(await row.getByText('Sospeso', { exact: true }).count(), 0)
  assert.equal(await giulia.evaluate(() => window.sameDocument), true)
  assert.deepEqual(app.errors, [])
})
