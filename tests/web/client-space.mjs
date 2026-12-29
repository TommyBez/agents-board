import { accept, button as namedButton, draft, openChannel, send } from '../../lib/testing/web/space-fixtures.mjs'
import { db, visible, workspace } from './helpers.mjs'

export const DESKTOP = { width: 1440, height: 940 }

export const composer = (page, channel = 'generale') => visible(page.getByRole('textbox', { name: `Scrivi in #${channel}…` }))
export const article = (page, text) => visible(page.getByRole('article').filter({ hasText: text })).first()
export const missing = (page) => visible(page.getByRole('heading', { name: 'Pagina non disponibile', exact: true }))

export const changeAddress = async (page, path) => {
  await page.evaluate((address) => {
    window.next.router.push(address)
  }, path)
  await page.waitForURL((url) => url.pathname === path)
}

export const post = async (page, text, channel) => {
  await composer(page, channel).fill(text)
  await visible(namedButton(page, 'Invia')).click()
  await visible(page.getByText(text, { exact: true }))
    .first()
    .waitFor()
}

export const openNegotiation = async (studio, here) => {
  await studio.goto(here)
  await openChannel(studio, 'trattativa', { isPrivate: true })
  await visible(namedButton(studio, 'Membri di #trattativa (1)')).click()
  const members = studio.getByRole('dialog', { name: 'Membri di #trattativa' })
  await members.getByRole('combobox', { name: 'Aggiungi persona' }).click()
  await studio.getByRole('option', { name: 'Anna Rossi (@anna) · Aurora', exact: true }).click()
  await button(members, 'Aggiungi').click()
  await button(members, 'Rimuovi @anna').waitFor()
  await members.getByText('@anna · Aurora', { exact: true }).waitFor()
  await members.getByText('@giulia · Tu', { exact: true }).waitFor()
}

export const clientSpace = async (t) => {
  const app = await workspace(t, ['giulia'])
  const studio = await app.memberPage('giulia')
  const aurora = await draft(studio, 'Aurora')
  const invitation = await send(app, studio, 'Aurora', 'anna@example.test')
  const client = await accept(app, db, invitation, 'anna', 'Anna', aurora)
  return { app, studio, aurora, client, here: `${aurora}/c/generale` }
}

export const button = (scope, name) => visible(namedButton(scope, name)).first()
export const heading = (page, name) => visible(page.getByRole('heading', { name, exact: true })).first()
export const details = (page) => visible(page.getByRole('region', { name: 'Dettagli task' }))

export const chooseOption = async (page, name) => {
  await button(details(page), 'Opzioni task').click()
  await page.getByRole('menuitem', { name, exact: true }).click()
  return page.getByRole('dialog', { name, exact: true })
}

export const newTask = async (page, channel, { text, expected, assignee }) => {
  await page.goto(`${channel}/task`)
  await button(page, 'Nuovo task').click()
  const dialog = page.getByRole('dialog', { name: 'Nuovo task' })
  await dialog.getByLabel('Cosa c’è da fare?').fill(text)
  await dialog.getByText('Altre opzioni', { exact: true }).click()
  await dialog.getByLabel('Risultato atteso (facoltativo)').fill(expected)
  await dialog.getByRole('combobox', { name: 'Assegna a' }).click()
  await page.getByRole('option', { name: assignee }).click()
  await button(dialog, 'Crea task').click()
  await page.waitForURL(/\/task\/conversazione\/[^/]+$/u)
  await details(page).getByText('Da fare', { exact: true }).waitFor()
  return new URL(page.url()).pathname
}
