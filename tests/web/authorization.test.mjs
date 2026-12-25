import assert from 'node:assert/strict'
import { test } from 'node:test'

import { button, heading } from '../../lib/testing/web/page.mjs'
import { createMember } from '../../lib/testing/workspace.mjs'
import { conversation, workspace } from './helpers.mjs'

test('visitors sign in, clients and non-admins stay out, the admin changes access', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t)
  await createMember(app.db, 'cliente', { internal: false })

  const visitor = await app.openPage()
  await visitor.goto('/c/generale')
  await visitor.waitForURL((url) => url.pathname === '/sign-in')
  await button(visitor, 'Invia il codice').waitFor()

  const client = await app.openPage()
  await client.goto('/sign-in')
  await app.enterCode(client, 'cliente')
  await client.waitForURL('/spazi')
  await client.goto('/c/generale')
  await client.waitForURL('/spazi')

  const elisa = await app.signIn('elisa')
  await elisa.goto('/admin')
  await heading(elisa, 'Pagina non disponibile').waitFor()
  assert.equal(await elisa.getByRole('heading', { name: /^Membri/u }).count(), 0)

  await elisa.goto('/c/generale/conversazione/missing-thread')
  await conversation(elisa).getByText('Conversazione non disponibile.').waitFor()

  const giulia = await app.signIn('giulia')
  await giulia.goto('/admin')
  await giulia.evaluate(() => Object.assign(window, { sameDocument: true }))
  const row = giulia.getByRole('listitem').filter({ hasText: 'elisa@example.test' })
  await button(row, 'Sospendi').click()
  await row.getByText('Sospeso', { exact: true }).waitFor()
  await button(row, 'Riattiva').click()
  await button(row, 'Sospendi').waitFor()
  assert.equal(await row.getByText('Sospeso', { exact: true }).count(), 0)
  assert.equal(await giulia.evaluate(() => window.sameDocument), true)
})
