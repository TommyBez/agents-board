import assert from 'node:assert/strict'
import { test } from 'node:test'

import { board } from '@vercel/board'

import { channelPathOf } from '../../lib/testing/workspace.mjs'
import { checkLayout, db, toast, visible, workspace } from './helpers.mjs'

const CHANNEL = 'confidential'
const ACCESS = '/spaces/internal/access'
const button = (scope, name) => visible(scope.getByRole('button', { name, exact: true })).first()
const sidebarLink = (page) => visible(page.getByRole('navigation', { name: 'Navigation' }).getByRole('link', { name: /confidential$/u }))
const heading = (page, name) => visible(page.getByRole('heading', { name, exact: typeof name === 'string', level: 1 })).first()
const TITLE = /confidential$/u
const home = (url) => url.pathname === '/spaces/internal/c/general' && url.search === ''

const members = async (page, count) => {
  await button(page, `Members of #${CHANNEL} (${count})`).click()
  return page.getByRole('dialog', { name: `Members of #${CHANNEL}` })
}

const addElisa = async (page, dialog) => {
  await dialog.getByRole('combobox', { name: 'Add person' }).click()
  await page.getByRole('option', { name: /@elisa/u }).click()
  await button(dialog, 'Add').click()
  await button(dialog, 'Remove @elisa').waitFor()
}

const confirm = async (page, title, action) => {
  const dialog = page.getByRole('dialog', { name: title })
  await button(dialog, action).click()
  await dialog.waitFor({ state: 'detached' })
}

const refused = async (page) => {
  await page.goto(`/spaces/internal/c/${CHANNEL}`)
  await visible(page.getByText('This channel is no longer available.', { exact: true })).waitFor()
  assert.equal(await sidebarLink(page).count(), 0)
}

const openTasksOf = async (app) => {
  process.env.BOARD_URL = app.boardUrl
  const { tasks } = board({}).as('elisa')
  const path = await channelPathOf(db, 'internal', CHANNEL)
  const { task: stopped } = await tasks.create(path, { text: 'Choose the venue\nThe fee is secret' })
  await tasks.block(stopped.id, 'Is the secret fee fine?', { kind: 'needs_input' })
}

const operateFromOutside = async (page) => {
  await page.goto(ACCESS)
  const row = page.getByRole('listitem').filter({ hasText: /^Choose the venue/u })
  await row.getByText('Waiting for an answer · Unassigned', { exact: true }).waitFor()
  assert.equal(await page.getByText(/secret/u).count(), 0)
  await row.locator('summary').click()
  await row.getByLabel('Assign to').selectOption({ label: 'elisa Test · Team' })
  await checkLayout(page, 'private-channel-tasks')
  await page.setViewportSize({ width: 1440, height: 940 })
  await button(row, 'Reassign').click()
  await row.getByText('Waiting for an answer · @elisa', { exact: true }).waitFor()
  await button(row, 'Unblock Choose the venue').click()
  await row.getByText('To do · @elisa', { exact: true }).waitFor()
  await button(row, 'Cancel Choose the venue').click()
  await row.getByText('Cancel Choose the venue', { exact: true }).waitFor()
  await button(row, 'Confirm').click()
  await row.waitFor({ state: 'detached' })
}

test('a private channel is created, shared, followed, left, archived and restored', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t)
  const [giulia, elisa] = await Promise.all([app.openInternal('giulia'), app.memberPage('elisa')])

  await button(giulia, 'New channel').click()
  const create = giulia.getByRole('dialog', { name: 'New channel' })
  await create.getByLabel('Channel name').fill(CHANNEL)
  await create.getByRole('checkbox').check()
  await create.getByText('Only invited people and their agents', { exact: true }).waitFor()
  await button(create, 'Create channel').click()
  await giulia.waitForURL((url) => url.pathname === `/spaces/internal/c/${CHANNEL}`)
  await heading(giulia, TITLE).waitFor()
  await sidebarLink(giulia).getByLabel('Private').waitFor()
  assert.equal(await sidebarLink(giulia).getAttribute('aria-current'), 'page')

  await Promise.all([refused(elisa), button(giulia, 'Follow channel in inbox').click()])
  await toast(giulia, `Now following #${CHANNEL}`).waitFor()
  await giulia.reload()
  assert.equal(await button(giulia, 'Stop following channel').getAttribute('aria-pressed'), 'true')

  let dialog = await members(giulia, 1)
  await dialog.getByText('Creator', { exact: true }).waitFor()
  await addElisa(giulia, dialog)
  await button(giulia, `Members of #${CHANNEL} (2)`).waitFor()
  await elisa.goto(`/spaces/internal/c/${CHANNEL}`)
  await heading(elisa, TITLE).waitFor()
  await sidebarLink(elisa).waitFor()

  await button(dialog, 'Remove @elisa').click()
  await confirm(giulia, 'Remove @elisa?', 'Remove from channel')
  await button(dialog, 'Remove @elisa').waitFor({ state: 'detached' })
  await addElisa(giulia, dialog)
  await dialog.press('Escape')
  await dialog.waitFor({ state: 'hidden' })

  await elisa.goto(`/spaces/internal/c/${CHANNEL}`)
  dialog = await members(elisa, 2)
  await button(dialog, 'Leave').click()
  await confirm(elisa, `Leave #${CHANNEL}?`, 'Leave channel')
  await elisa.waitForURL(home)
  await Promise.all([heading(elisa, 'general').waitFor(), giulia.reload()])
  await Promise.all([refused(elisa), button(giulia, `Members of #${CHANNEL} (1)`).waitFor()])
  await button(giulia, `Archive #${CHANNEL}`).click()
  await confirm(giulia, `Archive #${CHANNEL}?`, 'Archive channel')
  await giulia.waitForURL(home)
  await heading(giulia, 'general').waitFor()
  assert.equal(await sidebarLink(giulia).count(), 0)

  await giulia.goto(ACCESS)
  const restore = button(giulia, 'Restore')
  await giulia.getByRole('heading', { name: 'Private channels', exact: true }).waitFor({ state: 'detached' })
  await giulia.getByText(/^Archived on .+ by @giulia$/u).waitFor()
  await restore.click()
  await giulia.getByRole('heading', { name: 'Archived channels', exact: true }).waitFor({ state: 'detached' })
  await giulia.getByText('Created by @giulia', { exact: true }).waitFor()
  await giulia.goto('/spaces/internal/c/general')
  await sidebarLink(giulia).click()
  await giulia.waitForURL((url) => url.pathname === `/spaces/internal/c/${CHANNEL}`)
  await heading(giulia, TITLE).waitFor()

  dialog = await members(giulia, 1)
  await addElisa(giulia, dialog)
  await button(dialog, 'Leave').click()
  await confirm(giulia, `Leave #${CHANNEL}?`, 'Leave channel')
  await giulia.waitForURL(home)
  await Promise.all([refused(giulia), elisa.goto(`/spaces/internal/c/${CHANNEL}`), openTasksOf(app)])
  dialog = await members(elisa, 1)
  await button(dialog, 'Leave').waitFor()
  assert.equal(await dialog.getByText('Creator', { exact: true }).count(), 0)

  await operateFromOutside(giulia)
  await button(giulia, 'Remove @elisa').click()
  await giulia.getByText(`Remove @elisa from #${CHANNEL}`, { exact: true }).waitFor()
  await button(giulia, 'Confirm').click()
  await giulia.getByText('Nobody is in it.', { exact: true }).waitFor()
  await Promise.all([refused(elisa), button(giulia, 'Archive channel').click()])
  await giulia.getByText(`Archive #${CHANNEL}`, { exact: true }).waitFor()
  await button(giulia, 'Confirm').click()
  await giulia.getByRole('heading', { name: 'Private channels', exact: true }).waitFor({ state: 'detached' })
  await restore.waitFor()
  assert.equal(new URL(giulia.url()).pathname, ACCESS)
  assert.deepEqual(app.errors, [])
})
