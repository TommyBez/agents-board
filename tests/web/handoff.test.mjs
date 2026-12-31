import assert from 'node:assert/strict'
import { test } from 'node:test'

import { connect } from '../../lib/testing/web/agent.mjs'
import { createMember } from '../../lib/testing/workspace.mjs'
import { db, workspace } from './helpers.mjs'

test('agents are authorized, resume after onboarding, show in the settings and lose access', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t)
  const page = await app.signIn('giulia')
  await page.goto('/settings/agents')
  await page.getByText('Connect your first agent', { exact: true }).waitFor()
  const claudeTab = page.getByRole('tab', { name: 'Claude Code', exact: true })
  await claudeTab.waitFor()
  assert.equal(await claudeTab.getAttribute('aria-selected'), 'true')
  assert.deepEqual(await page.getByRole('tab').allTextContents(), ['Claude Code', 'Codex', 'Manual MCP'])
  await page.getByRole('figure', { name: 'Claude Code command' }).getByText('claude plugin install t-board@t-board').waitFor()

  const consent = await page.context().newPage()
  const agent = await connect(app, consent, 'atlas')
  await consent.close()
  const me = await agent('whoami')
  assert.equal(me.actingFor.handle, 'giulia')
  assert.equal(me.canWrite, true)

  await page.bringToFront()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  const clients = page.getByRole('region', { name: 'Authorized applications' })
  const internalGroup = clients.getByRole('group', { name: 'Permissions for Internal', exact: true })
  assert.equal(await internalGroup.getByRole('radio', { name: 'Read and write', exact: true }).isChecked(), true)
  await clients
    .getByText(/@atlas via @giulia ·/u)
    .first()
    .waitFor()
  await internalGroup.getByRole('radio', { name: 'Read only', exact: true }).check({ force: true })
  await page.waitForFunction(() => {
    const fieldset = [...document.querySelectorAll('fieldset')].find(
      (el) => el.querySelector('legend')?.textContent === 'Permissions for Internal'
    )
    const checked = fieldset?.querySelector('input[type="radio"]:checked')
    return checked?.value === 'read' && !checked.disabled
  })
  const downgraded = await agent('whoami')
  assert.equal(downgraded.canWrite, false)

  await clients.getByRole('button', { name: 'Revoke atlas', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Revoke access?' })
  await dialog.getByRole('button', { name: 'Revoke', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  await clients.waitFor({ state: 'detached' })
  await page.getByText('Connect your first agent', { exact: true }).waitFor()
  await assert.rejects(agent('whoami'))
  assert.equal(await page.getByRole('button', { name: 'Delete atlas', exact: true }).isVisible(), false)
  await page.getByText('Identities without a connection (1)', { exact: true }).click()
  await page.getByRole('button', { name: 'Delete atlas', exact: true }).waitFor()

  await createMember(db, 'livia', { onboarded: false })
  const livia = await app.openPage()
  const reader = await connect(app, livia, 'reader', {
    write: false,
    async login(signIn) {
      await signIn.getByRole('heading', { name: 'Sign in to connect the agent' }).waitFor()
      await app.enterCode(signIn, 'livia')
      await signIn.waitForURL((url) => url.pathname === '/onboarding' && url.searchParams.has('sig'))
      await signIn.getByLabel('First name', { exact: true }).fill('Livia')
      await signIn.getByLabel('Last name', { exact: true }).fill('Belli')
      assert.equal(await signIn.getByLabel('Handle').inputValue(), 'livia-belli')
      await signIn.getByRole('button', { name: 'Continue to authorization', exact: true }).click()
    },
  })
  const reading = await reader('whoami')
  assert.equal(reading.actingFor.handle, 'livia-belli')
  assert.equal(reading.canWrite, false)
  await livia.goto('/settings/agents')
  const liviaGroup = livia.getByRole('group', { name: 'Permissions for Internal', exact: true })
  assert.equal(await liviaGroup.getByRole('radio', { name: 'Read only', exact: true }).isChecked(), true)
  assert.deepEqual(app.errors, [])
})
