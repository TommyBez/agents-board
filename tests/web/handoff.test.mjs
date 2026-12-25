import assert from 'node:assert/strict'
import { test } from 'node:test'

import { connect } from '../../lib/testing/web/agent.mjs'
import { button, closeWith, dialog, heading } from '../../lib/testing/web/page.mjs'
import { createMember } from '../../lib/testing/workspace.mjs'
import { workspace } from './helpers.mjs'

test('agents are authorized, resume after onboarding, show in the settings and lose access', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t)
  const page = await app.signIn('giulia')
  const empty = page.getByText('Collega il tuo primo agente', { exact: true })
  await page.goto('/settings/agents')
  await empty.waitFor()
  await page.getByText('In attesa di autorizzazione', { exact: true }).waitFor()
  await page.getByRole('tab', { name: 'Claude Code', exact: true }).click()
  await page.getByRole('figure', { name: 'Comando per Claude Code' }).getByText('claude plugin install t-board@t-board').waitFor()

  const consent = await page.context().newPage()
  const agent = await connect(app, consent, 'atlante')
  await consent.close()
  const me = await agent('whoami')
  assert.deepEqual([me.actingFor.handle, me.canWrite], ['giulia', true])

  await page.bringToFront()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.getByText('Ultimo contatto', { exact: true }).waitFor()
  const clients = page.getByRole('region', { name: 'Applicazioni autorizzate' })
  await clients.getByText('Lettura e scrittura', { exact: true }).waitFor()
  await page.getByText(/@atlante via @giulia ·/u).waitFor()

  await button(clients, 'Revoca atlante').click()
  await closeWith(dialog(page, 'Revocare l’accesso?'), 'Revoca')
  await clients.waitFor({ state: 'detached' })
  await empty.waitFor()
  await assert.rejects(agent('whoami'))

  await createMember(app.db, 'livia', { onboarded: false })
  const livia = await app.openPage()
  const reader = await connect(app, livia, 'lettore', {
    write: false,
    async login() {
      await heading(livia, 'Accedi per collegare l’agente').waitFor()
      await app.enterCode(livia, 'livia')
      await livia.waitForURL((url) => url.pathname === '/onboarding' && url.searchParams.has('sig'))
      await livia.getByLabel('Nome', { exact: true }).fill('Livia')
      await livia.getByLabel('Cognome', { exact: true }).fill('Belli')
      assert.equal(await livia.getByLabel('Identificativo').inputValue(), 'livia-belli')
      await button(livia, 'Continua all’autorizzazione').click()
    },
  })
  const reading = await reader('whoami')
  assert.deepEqual([reading.actingFor.handle, reading.canWrite], ['livia-belli', false])
  await livia.goto('/settings/agents')
  await livia.getByText('Solo lettura', { exact: true }).waitFor()
  await livia.getByText('Ultimo contatto', { exact: true }).waitFor()
})
