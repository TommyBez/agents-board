import assert from 'node:assert/strict'
import { test } from 'node:test'

import { button, draft, link, seedClient } from '../../lib/testing/web/space-fixtures.mjs'
import { joinSpace } from '../../lib/testing/workspace.mjs'
import { checkLayout, db, visible, workspace } from './helpers.mjs'

const DESKTOP = { width: 1440, height: 940 }
const TITLE = 'Update the pricing'
const DEV = '@dev'

const panel = (page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Internal agents', exact: true }) })
const level = (page) => panel(page).getByRole('combobox', { name: 'Who can assign work to Dev' })

const setLevel = async (page, name) => {
  await level(page).click()
  await page.getByRole('option', { name, exact: true }).click()
  assert.equal(await panel(page).getByRole('status').count(), name === 'Disabled' ? 1 : 0)
  await button(panel(page), 'Save').click()
  await panel(page).getByText('Level updated.', { exact: true }).waitFor()
  await button(panel(page), 'Save').waitFor({ state: 'detached' })
  assert.equal(await level(page).getAttribute('title'), name)
}

const mentionable = async (page) => {
  await visible(page.getByRole('main').getByRole('button', { name: 'Mention someone', exact: true })).click()
  const people = page.getByRole('listbox', { name: 'People and agents to mention' })
  await people.getByRole('option').first().waitFor()
  return await people.getByRole('option').allTextContents()
}

const openNewTask = async (page, path) => {
  await page.goto(`${path}/c/general/task`)
  await visible(button(page, 'New task')).first().click()
  const dialog = page.getByRole('dialog', { name: 'New task' })
  await dialog.getByRole('combobox', { name: 'Assign to' }).click()
  await page.getByRole('option').first().waitFor()
  return dialog
}

const devIn = (texts) => texts.some((text) => text.includes(DEV))

test('the administrator decides who gives work to Dev in a space, and takes it back', { timeout: 300_000 }, async (t) => {
  const app = await workspace(t, ['giulia', 'luca'])
  const [studio, luca] = await Promise.all([app.memberPage('giulia'), app.memberPage('luca')])
  const path = await draft(studio, 'Aurora')
  const spaceId = await seedClient(app, db, path, 'anna', 'Anna')
  await joinSpace(db, 'user-luca', spaceId, 'team')
  const client = await app.memberPage('anna')
  let task = ''

  await t.test('no one finds Dev until the administrator gives it to the Team', async () => {
    await luca.goto(`${path}/people`)
    await luca.getByText('@luca', { exact: true }).waitFor()
    assert.equal(await panel(luca).count(), 0)
    await luca.goto(`${path}/c/general`)
    assert.equal(devIn(await mentionable(luca)), false)

    await studio.goto(`${path}/access`)
    assert.equal(await level(studio).getAttribute('title'), 'Disabled')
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
    await luca.goto(`${path}/c/general`)
    assert.equal(devIn(await mentionable(luca)), true)
    const dialog = await openNewTask(luca, path)
    await luca.getByRole('option', { name: DEV }).click()
    await dialog.getByLabel('What needs to be done?').fill(TITLE)
    await button(dialog, 'Create task').click()
    await luca.waitForURL(/\/task\/conversation\/[^/]+$/u)
    task = luca.url()
    await luca.getByText('Dev', { exact: true }).first().waitFor()
  })

  await t.test('the client does not find Dev, and reads who can give it work', async () => {
    await client.goto(`${path}/c/general`)
    assert.equal(devIn(await mentionable(client)), false)
    await openNewTask(client, path)
    assert.equal(await client.getByRole('option', { name: DEV }).count(), 0)
    await client.goto(`${path}/people`)
    await panel(client).getByText('@dev · Developer', { exact: true }).waitFor()
    await panel(client).getByText('The Team can give it work.', { exact: true }).waitFor()
    assert.equal(await link(client, 'See their tasks · @dev').count(), 0)
    await luca.goto(`${path}/people`)
    await link(luca, 'See their tasks · @dev').waitFor()
    await checkLayout(client, 'internal-agents-people')
    await client.setViewportSize(DESKTOP)
  })

  await t.test('disabling Dev leaves its task without assignee', async () => {
    await setLevel(studio, 'Disabled')
    await luca.goto(task)
    await luca.getByText('Anyone', { exact: true }).first().waitFor()
    await client.goto(`${path}/people`)
    await client.getByText('@anna · Contact', { exact: true }).waitFor()
    assert.equal(await panel(client).count(), 0)
  })

  await t.test('Internal has no client to give Dev to and stays active', async () => {
    await studio.goto('/spaces/internal/access')
    await panel(studio).waitFor()
    await studio.getByText('Day-to-day team work', { exact: true }).waitFor()
    await studio.getByText('Manager and contact', { exact: true }).waitFor()
    assert.equal(
      await studio
        .getByRole('listitem')
        .filter({ has: studio.getByText('Manage access') })
        .filter({ hasText: 'giulia Test' })
        .count(),
      0
    )
    await Array.fromAsync(['Suspend space', 'Archive space'], async (name) => {
      assert.equal(await studio.getByRole('button', { name }).count(), 0, name)
    })
    await level(studio).click()
    await studio.getByRole('option').first().waitFor()
    assert.equal(await studio.getByRole('option').count(), 3)
    await studio.keyboard.press('Escape')
    assert.equal(await level(studio).getAttribute('title'), 'Admin only')
  })
  assert.deepEqual(app.errors, [])
})
