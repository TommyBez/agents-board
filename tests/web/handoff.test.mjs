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
  const claudeTab = page.getByRole('tab', { name: 'Claude Code', exact: true })
  await claudeTab.waitFor()
  assert.equal(await claudeTab.getAttribute('aria-selected'), 'true')
  assert.deepEqual(await page.getByRole('tab').allTextContents(), ['Claude Code', 'Codex', 'MCP manuale'])
  await page.getByRole('figure', { name: 'Comando per Claude Code' }).getByText('claude plugin install t-board@t-board').waitFor()

  const consent = await page.context().newPage()
  const agent = await connect(app, consent, 'atlante')
  await consent.close()
  const me = await agent('whoami')
  assert.equal(me.actingFor.handle, 'giulia')
  assert.equal(me.canWrite, true)

  await page.bringToFront()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  const clients = page.getByRole('region', { name: 'Applicazioni autorizzate' })
  const internoGroup = clients.getByRole('group', { name: 'Permessi per Interno', exact: true })
  assert.equal(await internoGroup.getByRole('radio', { name: 'Lettura e scrittura', exact: true }).isChecked(), true)
  await clients
    .getByText(/@atlante via @giulia ·/u)
    .first()
    .waitFor()
  await internoGroup.getByRole('radio', { name: 'Solo lettura', exact: true }).check({ force: true })
  await page.waitForFunction(() => {
    const fieldset = [...document.querySelectorAll('fieldset')].find(
      (el) => el.querySelector('legend')?.textContent === 'Permessi per Interno'
    )
    const checked = fieldset?.querySelector('input[type="radio"]:checked')
    return checked?.value === 'read' && !checked.disabled
  })
  const downgraded = await agent('whoami')
  assert.equal(downgraded.canWrite, false)

  await clients.getByRole('button', { name: 'Revoca atlante', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Revocare l’accesso?' })
  await dialog.getByRole('button', { name: 'Revoca', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  await clients.waitFor({ state: 'detached' })
  await page.getByText('Collega il tuo primo agente', { exact: true }).waitFor()
  await assert.rejects(agent('whoami'))
  assert.equal(await page.getByRole('button', { name: 'Elimina atlante', exact: true }).isVisible(), false)
  await page.getByText('Identità senza collegamento (1)', { exact: true }).click()
  await page.getByRole('button', { name: 'Elimina atlante', exact: true }).waitFor()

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
  const liviaGroup = livia.getByRole('group', { name: 'Permessi per Interno', exact: true })
  assert.equal(await liviaGroup.getByRole('radio', { name: 'Solo lettura', exact: true }).isChecked(), true)
  assert.deepEqual(app.errors, [])
})
