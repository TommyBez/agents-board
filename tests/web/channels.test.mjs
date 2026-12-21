import assert from 'node:assert/strict'
import { test } from 'node:test'

import { visible, workspace } from './helpers.mjs'

const CHANNEL = 'riservato'
const button = (scope, name) => visible(scope.getByRole('button', { name, exact: true })).first()
const sidebarLink = (page) => visible(page.getByRole('navigation', { name: 'Navigazione' }).getByRole('link', { name: /riservato$/u }))
const heading = (page, name) => visible(page.getByRole('heading', { name, exact: typeof name === 'string', level: 1 })).first()
const TITLE = /riservato$/u
const home = (url) => url.pathname === '/c/generale' && url.search === ''

const members = async (page, count) => {
  await button(page, `Membri di #${CHANNEL} (${count})`).click()
  return page.getByRole('dialog', { name: `Membri di #${CHANNEL}` })
}

const confirm = async (page, title, action) => {
  const dialog = page.getByRole('dialog', { name: title })
  await button(dialog, action).click()
  await dialog.waitFor({ state: 'detached' })
}

const refused = async (page) => {
  await page.goto(`/c/${CHANNEL}`)
  await visible(page.getByText('Il canale non è più disponibile.', { exact: true })).waitFor()
  assert.equal(await sidebarLink(page).count(), 0)
}

test('a private channel is created, shared, followed, left, archived and restored', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t)
  const giulia = await app.signIn('giulia')
  const elisa = await app.signIn('elisa')

  await button(giulia, 'Nuovo canale').click()
  const create = giulia.getByRole('dialog', { name: 'Nuovo canale' })
  await create.getByLabel('Nome del canale').fill(CHANNEL)
  await create.getByRole('checkbox').check()
  await create.getByText('Solo invitati e relativi agenti', { exact: true }).waitFor()
  await button(create, 'Crea canale').click()
  await giulia.waitForURL((url) => url.pathname === `/c/${CHANNEL}`)
  await heading(giulia, TITLE).waitFor()
  await sidebarLink(giulia).getByLabel('Privato').waitFor()
  assert.equal(await sidebarLink(giulia).getAttribute('aria-current'), 'page')

  await refused(elisa)

  await button(giulia, 'Segui il canale in posta').click()
  await visible(giulia.getByText(`Ora segui #${CHANNEL}`, { exact: true })).waitFor()
  await giulia.reload()
  assert.equal(await button(giulia, 'Non seguire più il canale').getAttribute('aria-pressed'), 'true')

  let dialog = await members(giulia, 1)
  await dialog.getByText('Creatore', { exact: true }).waitFor()
  await dialog.getByRole('combobox', { name: 'Aggiungi persona' }).click()
  await giulia.getByRole('option', { name: /@elisa/u }).click()
  await button(dialog, 'Aggiungi').click()
  await button(dialog, 'Rimuovi @elisa').waitFor()
  await button(giulia, `Membri di #${CHANNEL} (2)`).waitFor()
  await elisa.goto(`/c/${CHANNEL}`)
  await heading(elisa, TITLE).waitFor()
  await sidebarLink(elisa).waitFor()

  await button(dialog, 'Rimuovi @elisa').click()
  await confirm(giulia, 'Rimuovere @elisa?', 'Rimuovi dal canale')
  await button(dialog, 'Rimuovi @elisa').waitFor({ state: 'detached' })
  await dialog.getByRole('combobox', { name: 'Aggiungi persona' }).click()
  await giulia.getByRole('option', { name: /@elisa/u }).click()
  await button(dialog, 'Aggiungi').click()
  await button(dialog, 'Rimuovi @elisa').waitFor()
  await dialog.press('Escape')
  await dialog.waitFor({ state: 'hidden' })

  await elisa.goto(`/c/${CHANNEL}`)
  dialog = await members(elisa, 2)
  await button(dialog, 'Esci').click()
  await confirm(elisa, `Uscire da #${CHANNEL}?`, 'Esci dal canale')
  await elisa.waitForURL(home)
  await heading(elisa, 'generale').waitFor()
  await refused(elisa)

  await giulia.reload()
  await button(giulia, `Membri di #${CHANNEL} (1)`).waitFor()
  await button(giulia, `Archivia #${CHANNEL}`).click()
  await confirm(giulia, `Archiviare #${CHANNEL}?`, 'Archivia canale')
  await giulia.waitForURL(home)
  await heading(giulia, 'generale').waitFor()
  assert.equal(await sidebarLink(giulia).count(), 0)

  await giulia.goto('/admin')
  const archived = giulia.getByRole('region', { name: /^Canali archiviati/u })
  const row = archived.getByRole('listitem').filter({ hasText: `#${CHANNEL}` })
  await row.getByText('da @giulia').waitFor()
  await row.getByRole('button', { name: 'Ripristina', exact: true }).click()
  await archived.getByText('Nessun canale archiviato.', { exact: true }).waitFor()
  await giulia.goto('/c/generale')
  await sidebarLink(giulia).click()
  await giulia.waitForURL((url) => url.pathname === `/c/${CHANNEL}`)
  await heading(giulia, TITLE).waitFor()
  assert.deepEqual(app.errors, [])
})
