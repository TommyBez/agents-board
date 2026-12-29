import assert from 'node:assert/strict'
import { test } from 'node:test'

import { accept, button, draft, link, send } from '../../lib/testing/web/space-fixtures.mjs'
import { joinSpace } from '../../lib/testing/workspace.mjs'
import { checkLayout, db, visible, workspace } from './helpers.mjs'

const DESKTOP = { width: 1440, height: 940 }
const TITLE = 'Aggiorna il listino'
const DEV = '@dev'

const panel = (page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Agenti interni', exact: true }) })
const level = (page) => panel(page).getByRole('combobox', { name: 'Chi può dare lavoro a Dev' })

const setLevel = async (page, name) => {
  await level(page).click()
  await page.getByRole('option', { name, exact: true }).click()
  assert.equal(await panel(page).getByRole('status').count(), name === 'Disabilitato' ? 1 : 0)
  await button(panel(page), 'Salva').click()
  await panel(page).getByText('Livello aggiornato.', { exact: true }).waitFor()
  await button(panel(page), 'Salva').waitFor({ state: 'detached' })
  assert.equal(await level(page).getAttribute('title'), name)
}

const mentionable = async (page) => {
  await visible(page.getByRole('main').getByRole('button', { name: 'Menziona qualcuno', exact: true })).click()
  const people = page.getByRole('listbox', { name: 'Persone e agenti da menzionare' })
  await people.getByRole('option').first().waitFor()
  return await people.getByRole('option').allTextContents()
}

const openNewTask = async (page, path) => {
  await page.goto(`${path}/c/generale/task`)
  await visible(button(page, 'Nuovo task')).first().click()
  const dialog = page.getByRole('dialog', { name: 'Nuovo task' })
  await dialog.getByRole('combobox', { name: 'Assegna a' }).click()
  await page.getByRole('option').first().waitFor()
  return dialog
}

const devIn = (texts) => texts.some((text) => text.includes(DEV))

test('the administrator decides who gives work to Dev in a space, and takes it back', { timeout: 300_000 }, async (t) => {
  const app = await workspace(t, ['giulia', 'luca'])
  const [studio, luca] = [await app.signIn('giulia'), await app.signIn('luca')]
  const path = await draft(studio, 'Aurora')
  const { rows } = await db.$client.query('SELECT id FROM organization WHERE slug = $1', [path.split('/').at(-1)])
  await joinSpace(db, 'user-luca', rows[0].id, 'team')
  const client = await accept(app, db, await send(app, studio, 'Aurora', 'anna@example.test'), 'anna', 'Anna', path)

  await t.test('no one finds Dev until the administrator gives it to the Team', async () => {
    await luca.goto(`${path}/persone`)
    await luca.getByText('@luca', { exact: true }).waitFor()
    assert.equal(await panel(luca).count(), 0)
    await luca.goto(`${path}/c/generale`)
    assert.equal(devIn(await mentionable(luca)), false)

    await studio.goto(`${path}/accessi`)
    assert.equal(await level(studio).getAttribute('title'), 'Disabilitato')
    await level(studio).click()
    await studio.getByRole('option').first().waitFor()
    assert.equal(await studio.getByRole('option').count(), 4)
    await studio.keyboard.press('Escape')
    await setLevel(studio, 'Team')
    await studio.reload()
    await panel(studio).waitFor()
    assert.equal(await level(studio).getAttribute('title'), 'Team')
    await checkLayout(studio, 'internal-agents')
    await studio.setViewportSize(DESKTOP)
  })

  await t.test('a colleague gives Dev a task', async () => {
    await luca.goto(`${path}/c/generale`)
    assert.equal(devIn(await mentionable(luca)), true)
    const dialog = await openNewTask(luca, path)
    await luca.getByRole('option', { name: DEV }).click()
    await dialog.getByLabel('Cosa c’è da fare?').fill(TITLE)
    await button(dialog, 'Crea task').click()
    await luca.waitForURL(/\/task\/conversazione\/[^/]+$/u)
    await studio.reload()
    await studio.getByText('Da fare · @dev').waitFor({ state: 'attached' })
    assert.equal(await studio.getByRole('heading', { name: 'Senza responsabile' }).count(), 0)
  })

  await t.test('the client does not find Dev, and reads who can give it work', async () => {
    await client.goto(`${path}/c/generale`)
    assert.equal(devIn(await mentionable(client)), false)
    await openNewTask(client, path)
    assert.equal(await client.getByRole('option', { name: DEV }).count(), 0)
    await client.goto(`${path}/persone`)
    await panel(client).getByText('@dev · Sviluppatore', { exact: true }).waitFor()
    await panel(client).getByText('Può dargli lavoro il Team.', { exact: true }).waitFor()
    assert.equal(await link(client, 'Vedi i suoi task · @dev').count(), 0)
    await luca.goto(`${path}/persone`)
    await link(luca, 'Vedi i suoi task · @dev').waitFor()
    await checkLayout(client, 'internal-agents-people')
    await client.setViewportSize(DESKTOP)
  })

  await t.test('disabling Dev leaves its task without assignee', async () => {
    await setLevel(studio, 'Disabilitato')
    await studio.getByRole('heading', { name: 'Senza responsabile' }).waitFor()
    await studio
      .getByRole('link', { name: new RegExp(TITLE, 'u') })
      .first()
      .waitFor()
    await client.goto(`${path}/persone`)
    await client.getByText('@anna · Referente', { exact: true }).waitFor()
    assert.equal(await panel(client).count(), 0)
  })

  await t.test('Interno has no client to give Dev to and stays active', async () => {
    await studio.goto('/spazi/interno/accessi')
    await panel(studio).waitFor()
    await studio.getByText('Il lavoro quotidiano del team', { exact: true }).waitFor()
    await studio.getByText('Gestore e referente', { exact: true }).waitFor()
    assert.equal(
      await studio
        .getByRole('listitem')
        .filter({ has: studio.getByText('Gestisci accesso') })
        .filter({ hasText: 'giulia Test' })
        .count(),
      0
    )
    await Array.fromAsync(['Sospendi spazio', 'Archivia spazio'], async (name) => {
      assert.equal(await studio.getByRole('button', { name }).count(), 0, name)
    })
    await level(studio).click()
    await studio.getByRole('option').first().waitFor()
    assert.equal(await studio.getByRole('option').count(), 3)
    await studio.keyboard.press('Escape')
    assert.equal(await level(studio).getAttribute('title'), 'Solo amministratore')
  })
  assert.deepEqual(app.errors, [])
})
