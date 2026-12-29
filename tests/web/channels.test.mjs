import assert from 'node:assert/strict'
import { test } from 'node:test'

import { board } from '@vercel/board'

import { channelPathOf } from '../../lib/testing/workspace.mjs'
import { checkLayout, db, toast, visible, workspace } from './helpers.mjs'

const CHANNEL = 'riservato'
const ACCESS = '/spazi/interno/accessi'
const button = (scope, name) => visible(scope.getByRole('button', { name, exact: true })).first()
const sidebarLink = (page) => visible(page.getByRole('navigation', { name: 'Navigazione' }).getByRole('link', { name: /riservato$/u }))
const heading = (page, name) => visible(page.getByRole('heading', { name, exact: typeof name === 'string', level: 1 })).first()
const TITLE = /riservato$/u
const home = (url) => url.pathname === '/spazi/interno/c/generale' && url.search === ''

const members = async (page, count) => {
  await button(page, `Membri di #${CHANNEL} (${count})`).click()
  return page.getByRole('dialog', { name: `Membri di #${CHANNEL}` })
}

const addElisa = async (page, dialog) => {
  await dialog.getByRole('combobox', { name: 'Aggiungi persona' }).click()
  await page.getByRole('option', { name: /@elisa/u }).click()
  await button(dialog, 'Aggiungi').click()
  await button(dialog, 'Rimuovi @elisa').waitFor()
}

const confirm = async (page, title, action) => {
  const dialog = page.getByRole('dialog', { name: title })
  await button(dialog, action).click()
  await dialog.waitFor({ state: 'detached' })
}

const refused = async (page) => {
  await page.goto(`/spazi/interno/c/${CHANNEL}`)
  await visible(page.getByText('Il canale non è più disponibile.', { exact: true })).waitFor()
  assert.equal(await sidebarLink(page).count(), 0)
}

const openTasksOf = async (app) => {
  process.env.BOARD_URL = app.boardUrl
  const { tasks } = board({}).as('elisa')
  const path = await channelPathOf(db, 'interno', CHANNEL)
  const { task: stopped } = await tasks.create(path, { text: 'Scegliere la sede\nIl canone è segreto' })
  await tasks.block(stopped.id, 'Va bene il canone segreto?', { kind: 'needs_input' })
}

const operateFromOutside = async (page) => {
  await page.goto(ACCESS)
  const row = page.getByRole('listitem').filter({ hasText: /^Scegliere la sede/u })
  await row.getByText('Attende risposta · Senza responsabile', { exact: true }).waitFor()
  assert.equal(await page.getByText(/segreto/u).count(), 0)
  await row.locator('summary').click()
  await row.getByLabel('Assegna a').selectOption({ label: 'elisa Test · Team' })
  await checkLayout(page, 'private-channel-tasks')
  await page.setViewportSize({ width: 1440, height: 940 })
  await button(row, 'Riassegna').click()
  await row.getByText('Attende risposta · @elisa', { exact: true }).waitFor()
  await button(row, 'Sblocca Scegliere la sede').click()
  await row.getByText('Da fare · @elisa', { exact: true }).waitFor()
  await button(row, 'Annulla Scegliere la sede').click()
  await row.getByText('Annulla Scegliere la sede', { exact: true }).waitFor()
  await button(row, 'Conferma').click()
  await row.waitFor({ state: 'detached' })
}

test('a private channel is created, shared, followed, left, archived and restored', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t)
  const [giulia, elisa] = await Promise.all([app.openInterno('giulia'), app.memberPage('elisa')])

  await button(giulia, 'Nuovo canale').click()
  const create = giulia.getByRole('dialog', { name: 'Nuovo canale' })
  await create.getByLabel('Nome del canale').fill(CHANNEL)
  await create.getByRole('checkbox').check()
  await create.getByText('Solo invitati e relativi agenti', { exact: true }).waitFor()
  await button(create, 'Crea canale').click()
  await giulia.waitForURL((url) => url.pathname === `/spazi/interno/c/${CHANNEL}`)
  await heading(giulia, TITLE).waitFor()
  await sidebarLink(giulia).getByLabel('Privato').waitFor()
  assert.equal(await sidebarLink(giulia).getAttribute('aria-current'), 'page')

  await Promise.all([refused(elisa), button(giulia, 'Segui il canale in posta').click()])
  await toast(giulia, `Ora segui #${CHANNEL}`).waitFor()
  await giulia.reload()
  assert.equal(await button(giulia, 'Non seguire più il canale').getAttribute('aria-pressed'), 'true')

  let dialog = await members(giulia, 1)
  await dialog.getByText('Creatore', { exact: true }).waitFor()
  await addElisa(giulia, dialog)
  await button(giulia, `Membri di #${CHANNEL} (2)`).waitFor()
  await elisa.goto(`/spazi/interno/c/${CHANNEL}`)
  await heading(elisa, TITLE).waitFor()
  await sidebarLink(elisa).waitFor()

  await button(dialog, 'Rimuovi @elisa').click()
  await confirm(giulia, 'Rimuovere @elisa?', 'Rimuovi dal canale')
  await button(dialog, 'Rimuovi @elisa').waitFor({ state: 'detached' })
  await addElisa(giulia, dialog)
  await dialog.press('Escape')
  await dialog.waitFor({ state: 'hidden' })

  await elisa.goto(`/spazi/interno/c/${CHANNEL}`)
  dialog = await members(elisa, 2)
  await button(dialog, 'Esci').click()
  await confirm(elisa, `Uscire da #${CHANNEL}?`, 'Esci dal canale')
  await elisa.waitForURL(home)
  await Promise.all([heading(elisa, 'generale').waitFor(), giulia.reload()])
  await Promise.all([refused(elisa), button(giulia, `Membri di #${CHANNEL} (1)`).waitFor()])
  await button(giulia, `Archivia #${CHANNEL}`).click()
  await confirm(giulia, `Archiviare #${CHANNEL}?`, 'Archivia canale')
  await giulia.waitForURL(home)
  await heading(giulia, 'generale').waitFor()
  assert.equal(await sidebarLink(giulia).count(), 0)

  await giulia.goto(ACCESS)
  const restore = button(giulia, 'Ripristina')
  await giulia.getByRole('heading', { name: 'Canali privati', exact: true }).waitFor({ state: 'detached' })
  await giulia.getByText(/^Archiviato il .+ da @giulia$/u).waitFor()
  await restore.click()
  await giulia.getByRole('heading', { name: 'Canali archiviati', exact: true }).waitFor({ state: 'detached' })
  await giulia.getByText('Creato da @giulia', { exact: true }).waitFor()
  await giulia.goto('/spazi/interno/c/generale')
  await sidebarLink(giulia).click()
  await giulia.waitForURL((url) => url.pathname === `/spazi/interno/c/${CHANNEL}`)
  await heading(giulia, TITLE).waitFor()

  dialog = await members(giulia, 1)
  await addElisa(giulia, dialog)
  await button(dialog, 'Esci').click()
  await confirm(giulia, `Uscire da #${CHANNEL}?`, 'Esci dal canale')
  await giulia.waitForURL(home)
  await Promise.all([refused(giulia), elisa.goto(`/spazi/interno/c/${CHANNEL}`), openTasksOf(app)])
  dialog = await members(elisa, 1)
  await button(dialog, 'Esci').waitFor()
  assert.equal(await dialog.getByText('Creatore', { exact: true }).count(), 0)

  await operateFromOutside(giulia)
  await button(giulia, 'Rimuovi @elisa').click()
  await giulia.getByText(`Rimuovi @elisa da #${CHANNEL}`, { exact: true }).waitFor()
  await button(giulia, 'Conferma').click()
  await giulia.getByText('Nessuno ne fa parte.', { exact: true }).waitFor()
  await Promise.all([refused(elisa), button(giulia, 'Archivia canale').click()])
  await giulia.getByText(`Archivia #${CHANNEL}`, { exact: true }).waitFor()
  await button(giulia, 'Conferma').click()
  await giulia.getByRole('heading', { name: 'Canali privati', exact: true }).waitFor({ state: 'detached' })
  await restore.waitFor()
  assert.equal(new URL(giulia.url()).pathname, ACCESS)
  assert.deepEqual(app.errors, [])
})
