import assert from 'node:assert/strict'
import { test } from 'node:test'

import { accept, draft, openChannel, send } from '../../lib/testing/web/space-fixtures.mjs'
import { article, button, composer, DESKTOP } from './client-space.mjs'
import { checkLayout, db, visible, workspace } from './helpers.mjs'

const link = (scope, name) => visible(scope.getByRole('link', { name, exact: typeof name === 'string' })).first()
const navigation = (page) => page.getByRole('navigation', { name: 'Navigazione' })

test('a client space from the invitation to channels, people and agent settings', { timeout: 300_000 }, async (t) => {
  const app = await workspace(t, ['giulia'])
  const studio = await app.memberPage('giulia')
  const path = await draft(studio, 'Aurora')
  const invitation = await send(app, studio, 'Aurora', 'anna@example.test')
  const client = await accept(app, db, invitation, 'anna', 'Anna', path)

  await t.test('the welcome names who answers and lets the client write the first message', async () => {
    const welcome = client.getByRole('region', { name: 'Benvenuto' })
    await welcome.getByRole('heading', { name: 'Ciao Anna', exact: true }).waitFor()
    await welcome.getByRole('listitem').filter({ hasText: 'giulia Test' }).getByText('Team · Gestore', { exact: false }).waitFor()
    await checkLayout(client, 'space-home')
    await client.setViewportSize(DESKTOP)
    assert.equal(await composer(client, 'generale').inputValue(), '')
    await composer(client, 'generale').fill('Controlli il titolo della guida?')
    await button(client, 'Invia').click()
    const message = article(client, 'Controlli il titolo della guida?')
    await message.waitFor()
    await button(welcome, 'Chiudi benvenuto').click()
    await welcome.waitFor({ state: 'detached' })

    const id = await message.getAttribute('data-message-id')
    const reopen = await app.openPage()
    await reopen.goto(`${path}/apri/${id}`)
    await reopen.waitForURL('**/sign-in?spazio=*')
    await app.enterCode(reopen, 'anna')
    await reopen.waitForURL(`${app.origin + path}/c/generale/conversazione/${id}`)
    await article(reopen, 'Controlli il titolo della guida?').waitFor()
    await reopen.context().close()
  })

  await t.test('the client opens a public channel, and does not see a private one of the team', async () => {
    await button(client, 'Nuovo canale').click()
    const dialog = client.getByRole('dialog', { name: 'Nuovo canale' })
    await dialog.getByLabel('Nome del canale').fill('testi')
    assert.equal(await dialog.getByRole('checkbox').count(), 0)
    await button(dialog, 'Crea canale').click()
    await client.waitForURL((url) => url.pathname === `${path}/c/testi`)
    await composer(client, 'testi').waitFor()

    await studio.goto(`${path}/c/testi`)
    await composer(studio, 'testi').waitFor()
    await studio.setViewportSize({ width: 320, height: 844 })
    await button(studio, 'Archivia #testi').waitFor()
    await studio.setViewportSize(DESKTOP)
    await openChannel(studio, 'preventivo', { isPrivate: true })
    await button(studio, 'Archivia #preventivo').waitFor()
    await studio.setViewportSize({ width: 320, height: 844 })
    await button(studio, 'Archivia #preventivo').waitFor()
    await button(studio, 'Membri di #preventivo (1)').waitFor()
    await studio.setViewportSize(DESKTOP)
    await client.reload()
    await link(navigation(client), 'testi').waitFor()
    assert.equal(
      await navigation(client)
        .getByRole('link', { name: /preventivo/u })
        .count(),
      0
    )
    await client.goto(`${path}/c/preventivo`)
    await visible(client.getByText('Il canale non è più disponibile.', { exact: true })).waitFor()
  })

  await t.test('the client finds who takes part, and the way back from the settings of agents', async () => {
    await client.goto(`${path}/c/testi`)
    await link(navigation(client), 'Persone e agenti').click()
    await client.waitForURL((url) => url.pathname === `${path}/persone`)
    await client.getByText('@giulia · Gestore · Referente', { exact: true }).waitFor()
    await client.getByText('@anna · Referente', { exact: true }).waitFor()
    await Array.fromAsync(['Team', 'Aurora'], async (side) => {
      await visible(client.getByRole('main').getByRole('heading', { name: side, exact: true })).waitFor()
    })
    await checkLayout(client, 'space-people')
    await client.setViewportSize(DESKTOP)
    await link(client.getByRole('main'), /^Vedi i suoi task · @giulia/u).click()
    await client.waitForURL((url) => url.pathname === `${path}/persone/giulia`)
    await link(client.locator('header'), 'Persone e agenti').click()
    await client.waitForURL((url) => url.pathname === `${path}/persone`)
    await link(navigation(client), 'Collega agente').click()
    await client.waitForURL((url) => url.pathname === '/settings/agents' && url.searchParams.get('spazio') === path.split('/').at(-1))
    assert.equal(await client.getByRole('navigation', { name: 'Filtra per spazio' }).count(), 0)
    assert.equal(await client.getByRole('tab', { name: 'Claude Code', exact: true }).getAttribute('aria-selected'), 'true')
    await client.getByRole('figure', { name: 'Comando per Claude Code' }).getByText('claude plugin install t-board@t-board').waitFor()
    await link(client, 'Torna a Aurora').click()
    await client.waitForURL(`${app.origin + path}/c/generale`)
  })
  assert.deepEqual(app.errors, [])
})
