import assert from 'node:assert/strict'
import { test } from 'node:test'

import { accept, review, send } from '../../lib/testing/web/space-fixtures.mjs'
import { button, chooseOption, clientSpace, DESKTOP, details, heading, newTask } from './client-space.mjs'
import { checkLayout, db } from './helpers.mjs'

const manageParticipants = async (app, studio, path) => {
  await studio.goto(`${path}/access`)
  await studio.getByText('Invite person', { exact: true }).click()
  const address = studio.getByLabel('Email address').first()
  await address.fill('anna@example.test')
  await review(studio, 'Team')
  await studio.getByRole('alert').filter({ hasText: 'This person is already part of the space.' }).waitFor()
  assert.equal(await address.inputValue(), 'anna@example.test')
  const carla = await accept(app, db, await send(app, studio, 'Aurora', 'carla@example.test'), 'carla', 'Carla', path)
  await studio.reload()
  const participant = studio
    .locator('li')
    .filter({ has: studio.getByText('Manage access') })
    .filter({ hasText: 'Carla' })
  const manage = async (name, confirm, acknowledge = false) => {
    if (!(await participant.locator('details').evaluate((element) => element.open))) {
      await participant.getByText('Manage access').click()
    }
    await button(participant, name).click()
    if (confirm) {
      await (acknowledge ? participant.getByRole('checkbox', { name: confirm }).check() : participant.getByText(confirm).waitFor())
      await button(participant, 'Confirm').click()
    }
  }
  await manage('Appoint contact', /Pending decisions/u)
  await participant.getByText(/Client contact/u).waitFor()
  await manage('Disable connections', /Revokes all their agents/u)
  await button(participant, 'Allow connections').waitFor()
  await carla.goto('/settings/agents')
  await carla.getByText('Connections disabled by the manager.').waitFor()
  assert.equal(await carla.getByText('Connect your first agent').count(), 0)
  await manage('Allow connections')
  await button(participant, 'Disable connections').waitFor()
  await carla.reload()
  await carla.getByText('Connect your first agent', { exact: true }).waitFor()
  await manage('Remove from space', /^Remove @/u, true)
  await participant.waitFor({ state: 'detached' })
  await carla.goto('/')
  await carla.waitForURL('**/spaces')
  await carla.getByRole('heading', { name: 'You have no active spaces' }).waitFor()
  const { rows } = await db.$client.query(`SELECT "suspendedAt" FROM "user" WHERE email = 'carla@example.test'`)
  assert.deepEqual(rows, [{ suspendedAt: null }])
  await carla.context().close()
}

test('a manager controls participation and archives a space', { timeout: 240_000 }, async (t) => {
  const { app, studio, aurora: path, client } = await clientSpace(t)

  await t.test('the manager changes who takes part, and archives only without open tasks', async () => {
    const task = await newTask(studio, `${path}/c/general`, {
      text: 'Approve the cover',
      expected: 'A yes or a no',
      assignee: /@anna/u,
    })
    await manageParticipants(app, studio, path)
    assert.equal(await studio.getByRole('button', { name: 'Archive space' }).count(), 0)
    await studio.getByText('To archive, finish or cancel the open task.', { exact: true }).waitFor()
    await checkLayout(studio, 'space-access')
    await studio.setViewportSize(DESKTOP)
    await studio.goto(task)
    const cancel = await chooseOption(studio, 'Cancel task')
    await button(cancel, 'Cancel task').click()
    await details(studio).getByText('Canceled', { exact: true }).waitFor()
    await studio.goto(`${path}/access`)
    await button(studio, 'Archive space').click()
    await studio.getByRole('checkbox', { name: /Scheduled messages are canceled/u }).check()
    await button(studio, 'Confirm').click()
    await heading(studio, 'Space status · Archived').waitFor()
  })

  await t.test('an archived space, one that does not exist and a missing conversation are not available', async () => {
    await Array.fromAsync([path, `/spaces/s-${'0'.repeat(24)}`, `${path}/open/m-missing`], async (address) => {
      await client.goto(address)
      await heading(client, 'Page unavailable').waitFor()
    })
  })
  assert.deepEqual(app.errors, [])
})
