import assert from 'node:assert/strict'
import { test } from 'node:test'

import { connect } from '../../lib/testing/web/agent.mjs'
import { createMember } from '../../lib/testing/workspace.mjs'
import { db, workspace } from './helpers.mjs'

test('agents are authorized, resume after onboarding, show in the settings and lose access', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t)
  const page = await app.signIn('giulia')
  await page.goto('/settings/agents')
  await page.getByText('Collega il tuo primo agente', { exact: true }).waitFor()
  await page.getByText('In attesa di autorizzazione', { exact: true }).waitFor()
  await page.getByRole('tab', { name: 'Claude Code', exact: true }).click()
  await page.getByRole('figure', { name: 'Comando per Claude Code' }).getByText('claude plugin install t-board@t-board').waitFor()

  const consent = await page.context().newPage()
  const agent = await connect(app, consent, 'atlante')
  await consent.close()
  const me = await agent('whoami')
  assert.equal(me.actingFor.handle, 'giulia')
  assert.equal(me.canWrite, true)

  await page.bringToFront()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.getByText('Ultimo contatto', { exact: true }).waitFor()
  const clients = page.getByRole('region', { name: 'Applicazioni autorizzate' })
  await clients.getByText('Lettura e scrittura', { exact: true }).waitFor()
  await page
    .getByText(/@atlante via @giulia ·/u)
    .first()
    .waitFor()

  await clients.getByRole('button', { name: 'Verifica ricezione', exact: true }).click()
  await clients.getByText('In attesa di conferma', { exact: true }).waitFor()
  const { deliveryCheck } = await agent('get_briefing')
  assert.deepEqual(await agent('confirm_receipt', { checkId: deliveryCheck.checkId }), { confirmed: true })
  await clients.getByRole('button', { name: 'Controlla risposta', exact: true }).click()
  await clients.getByText('Ricezione verificata', { exact: true }).waitFor()

  await clients.getByRole('button', { name: 'Revoca atlante', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Revocare l’accesso?' })
  await dialog.getByRole('button', { name: 'Revoca', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  await clients.waitFor({ state: 'detached' })
  await page.getByText('Collega il tuo primo agente', { exact: true }).waitFor()
  await assert.rejects(agent('whoami'))

  await createMember(db, 'livia', { onboarded: false })
  const livia = await app.openPage()
  const reader = await connect(app, livia, 'lettore', {
    write: false,
    async login(signIn) {
      await signIn.getByRole('heading', { name: 'Accedi per collegare l’agente' }).waitFor()
      await app.enterCode(signIn, 'livia')
      await signIn.waitForURL((url) => url.pathname === '/onboarding' && url.searchParams.has('sig'))
      await signIn.getByLabel('Nome', { exact: true }).fill('Livia')
      await signIn.getByLabel('Cognome', { exact: true }).fill('Belli')
      assert.equal(await signIn.getByLabel('Identificativo').inputValue(), 'livia-belli')
      await signIn.getByRole('button', { name: 'Continua all’autorizzazione', exact: true }).click()
    },
  })
  const reading = await reader('whoami')
  assert.equal(reading.actingFor.handle, 'livia-belli')
  assert.equal(reading.canWrite, false)
  await livia.goto('/settings/agents')
  await livia.getByText('Solo lettura', { exact: true }).waitFor()
  await livia.getByText('Ultimo contatto', { exact: true }).waitFor()
  assert.deepEqual(app.errors, [])
})
