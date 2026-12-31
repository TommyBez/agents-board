import assert from 'node:assert/strict'
import { test } from 'node:test'

import { accept, draft, openChannel, send } from '../../lib/testing/web/space-fixtures.mjs'
import { article, button, composer, DESKTOP } from './client-space.mjs'
import { checkLayout, db, visible, workspace } from './helpers.mjs'

const link = (scope, name) => visible(scope.getByRole('link', { name, exact: typeof name === 'string' })).first()
const navigation = (page) => page.getByRole('navigation', { name: 'Navigation' })

test('a client space from the invitation to channels, people and agent settings', { timeout: 300_000 }, async (t) => {
  const app = await workspace(t, ['giulia'])
  const studio = await app.memberPage('giulia')
  const path = await draft(studio, 'Aurora')
  const invitation = await send(app, studio, 'Aurora', 'anna@example.test')
  const client = await accept(app, db, invitation, 'anna', 'Anna', path)

  await t.test('the welcome names who answers and lets the client write the first message', async () => {
    const welcome = client.getByRole('region', { name: 'Welcome' })
    await welcome.getByRole('heading', { name: 'Hi Anna', exact: true }).waitFor()
    await welcome.getByRole('listitem').filter({ hasText: 'giulia Test' }).getByText('Team · Manager', { exact: false }).waitFor()
    await checkLayout(client, 'space-home')
    await client.setViewportSize(DESKTOP)
    assert.equal(await composer(client, 'general').inputValue(), '')
    await composer(client, 'general').fill('Are you checking the guide title?')
    await button(client, 'Send').click()
    const message = article(client, 'Are you checking the guide title?')
    await message.waitFor()
    await button(welcome, 'Close welcome message').click()
    await welcome.waitFor({ state: 'detached' })

    const id = await message.getAttribute('data-message-id')
    const reopen = await app.openPage()
    await reopen.goto(`${path}/open/${id}`)
    await reopen.waitForURL('**/sign-in?space=*')
    await app.enterCode(reopen, 'anna')
    await reopen.waitForURL(`${app.origin + path}/c/general/conversation/${id}`)
    await article(reopen, 'Are you checking the guide title?').waitFor()
    await reopen.context().close()
  })

  await t.test('the client opens a public channel, and does not see a private one of the team', async () => {
    await button(client, 'New channel').click()
    const dialog = client.getByRole('dialog', { name: 'New channel' })
    await dialog.getByLabel('Channel name').fill('copy')
    assert.equal(await dialog.getByRole('checkbox').count(), 0)
    await button(dialog, 'Create channel').click()
    await client.waitForURL((url) => url.pathname === `${path}/c/copy`)
    await composer(client, 'copy').waitFor()

    await studio.goto(`${path}/c/copy`)
    await composer(studio, 'copy').waitFor()
    await studio.setViewportSize({ width: 320, height: 844 })
    await button(studio, 'Archive #copy').waitFor()
    await studio.setViewportSize(DESKTOP)
    await openChannel(studio, 'quote', { isPrivate: true })
    await button(studio, 'Archive #quote').waitFor()
    await studio.setViewportSize({ width: 320, height: 844 })
    await button(studio, 'Archive #quote').waitFor()
    await button(studio, 'Members of #quote (1)').waitFor()
    await studio.setViewportSize(DESKTOP)
    await client.reload()
    await link(navigation(client), 'copy').waitFor()
    assert.equal(await navigation(client).getByRole('link', { name: /quote/u }).count(), 0)
    await client.goto(`${path}/c/quote`)
    await visible(client.getByText('This channel is no longer available.', { exact: true })).waitFor()
  })

  await t.test('the client finds who takes part, and the way back from the settings of agents', async () => {
    await client.goto(`${path}/c/copy`)
    await link(navigation(client), 'People and agents').click()
    await client.waitForURL((url) => url.pathname === `${path}/people`)
    await client.getByText('@giulia · Manager · Contact', { exact: true }).waitFor()
    await client.getByText('@anna · Contact', { exact: true }).waitFor()
    await Array.fromAsync(['Team', 'Aurora'], async (side) => {
      await visible(client.getByRole('main').getByRole('heading', { name: side, exact: true })).waitFor()
    })
    await checkLayout(client, 'space-people')
    await client.setViewportSize(DESKTOP)
    await link(client.getByRole('main'), /^See their tasks · @giulia/u).click()
    await client.waitForURL((url) => url.pathname === `${path}/people/giulia`)
    await link(client.locator('header'), 'People and agents').click()
    await client.waitForURL((url) => url.pathname === `${path}/people`)
    await link(navigation(client), 'Connect agent').click()
    await client.waitForURL((url) => url.pathname === '/settings/agents' && url.searchParams.get('space') === path.split('/').at(-1))
    assert.equal(await client.getByRole('navigation', { name: 'Filter by space' }).count(), 0)
    assert.equal(await client.getByRole('tab', { name: 'Claude Code', exact: true }).getAttribute('aria-selected'), 'true')
    await client.getByRole('figure', { name: 'Claude Code command' }).getByText('claude plugin install t-board@t-board').waitFor()
    await link(client, 'Back to Aurora').click()
    await client.waitForURL(`${app.origin + path}/c/general`)
  })
  assert.deepEqual(app.errors, [])
})
