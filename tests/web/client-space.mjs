import { button as namedButton, draft, openChannel, seedClient } from '../../lib/testing/web/space-fixtures.mjs'
import { db, visible, workspace } from './helpers.mjs'

export const DESKTOP = { width: 1440, height: 940 }

export const composer = (page, channel = 'general') => visible(page.getByRole('textbox', { name: `Write in #${channel}…` }))
export const article = (page, text) => visible(page.getByRole('article').filter({ hasText: text })).first()
export const missing = (page) => visible(page.getByRole('heading', { name: 'Page unavailable', exact: true }))

export const changeAddress = async (page, path) => {
  await page.evaluate((address) => {
    window.next.router.push(address)
  }, path)
  await page.waitForURL((url) => url.pathname === path)
}

export const post = async (page, text, channel) => {
  await composer(page, channel).fill(text)
  await visible(namedButton(page, 'Send')).click()
  await visible(page.getByText(text, { exact: true }))
    .first()
    .waitFor()
}

export const openNegotiation = async (studio, here) => {
  await studio.goto(here)
  await openChannel(studio, 'negotiation', { isPrivate: true })
  await visible(namedButton(studio, 'Members of #negotiation (1)')).click()
  const members = studio.getByRole('dialog', { name: 'Members of #negotiation' })
  await members.getByRole('combobox', { name: 'Add person' }).click()
  await studio.getByRole('option', { name: 'Anna Rossi (@anna) · Aurora', exact: true }).click()
  await button(members, 'Add').click()
  await button(members, 'Remove @anna').waitFor()
  await members.getByText('@anna · Aurora', { exact: true }).waitFor()
  await members.getByText('@giulia · You', { exact: true }).waitFor()
}

export const clientSpace = async (t) => {
  const app = await workspace(t, ['giulia'])
  const studio = await app.memberPage('giulia')
  const aurora = await draft(studio, 'Aurora')
  await seedClient(app, db, aurora, 'anna', 'Anna')
  const client = await app.memberPage('anna')
  const here = `${aurora}/c/general`
  await client.goto(here)
  return { app, studio, aurora, client, here }
}

export const button = (scope, name) => visible(namedButton(scope, name)).first()
export const heading = (page, name) => visible(page.getByRole('heading', { name, exact: true })).first()
export const details = (page) => visible(page.getByRole('region', { name: 'Task details' }))

export const chooseOption = async (page, name) => {
  await button(details(page), 'Task options').click()
  await page.getByRole('menuitem', { name, exact: true }).click()
  return page.getByRole('dialog', { name, exact: true })
}

export const newTask = async (page, channel, { text, expected, assignee }) => {
  await page.goto(`${channel}/task`)
  await button(page, 'New task').click()
  const dialog = page.getByRole('dialog', { name: 'New task' })
  await dialog.getByLabel('What needs to be done?').fill(text)
  await dialog.getByText('More options', { exact: true }).click()
  await dialog.getByLabel('Expected result (optional)').fill(expected)
  await dialog.getByRole('combobox', { name: 'Assign to' }).click()
  await page.getByRole('option', { name: assignee }).click()
  await button(dialog, 'Create task').click()
  await page.waitForURL(/\/task\/conversation\/[^/]+$/u)
  await details(page).getByText('To do', { exact: true }).waitFor()
  return new URL(page.url()).pathname
}
