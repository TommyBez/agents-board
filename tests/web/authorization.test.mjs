import assert from 'node:assert/strict'
import { test } from 'node:test'

import { link } from '../../lib/testing/web/space-fixtures.mjs'
import { createMember } from '../../lib/testing/workspace.mjs'
import { db, visible, workspace } from './helpers.mjs'

test('visitors sign in, clients and non-admins stay out, the admin changes access', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t)
  await createMember(db, 'cliente', { internal: false })

  const visitor = await app.openPage()
  await visitor.goto('/spazi/interno/c/generale')
  await visitor.waitForURL((url) => url.pathname === '/sign-in')
  await visitor.getByRole('button', { name: 'Invia il codice', exact: true }).waitFor()

  const client = await app.openPage()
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
