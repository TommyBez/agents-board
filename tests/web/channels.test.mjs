import assert from 'node:assert/strict'
import { test } from 'node:test'

import { button, choose, closeWith, dialog, follow, heading, visible } from '../../lib/testing/web/page.mjs'
import { sidebar, toast, workspace } from './helpers.mjs'

const TITLE = /riservato$/u
const sidebarLink = (page) => sidebar(page).getByRole('link', { name: TITLE })

const openMembers = async (page, count) => {
  await button(page, `Membri di #riservato (${count})`).click()
  return dialog(page, 'Membri di #riservato')
}

const addElisa = async (members) => {
  await choose(members.getByRole('combobox', { name: 'Aggiungi persona' }), /@elisa/u)
  await button(members, 'Aggiungi').click()
  await button(members, 'Rimuovi @elisa').waitFor()
}

const refused = async (page) => {
  await page.goto('/c/riservato')
  await visible(page.getByText('Il canale non è più disponibile.', { exact: true })).waitFor()
  assert.equal(await sidebarLink(page).count(), 0)
}

test('a private channel is created, shared, followed, left, archived and restored', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t)
  const giulia = await app.signIn('giulia')
  const elisa = await app.signIn('elisa')

  await button(giulia, 'Nuovo canale').click()
  const create = dialog(giulia, 'Nuovo canale')
  await create.getByLabel('Nome del canale').fill('riservato')
  await create.getByRole('checkbox').check()
  await create.getByText('Solo invitati e relativi agenti', { exact: true }).waitFor()
  await follow(button(create, 'Crea canale'), '/c/riservato')
  await heading(giulia, TITLE).waitFor()
  await sidebarLink(giulia).getByLabel('Privato').waitFor()
  assert.equal(await sidebarLink(giulia).getAttribute('aria-current'), 'page')

  await refused(elisa)

  await button(giulia, 'Segui il canale in posta').click()
  await toast(giulia, 'Ora segui #riservato').waitFor()
  await giulia.reload()
  assert.equal(await button(giulia, 'Non seguire più il canale').getAttribute('aria-pressed'), 'true')

  const members = await openMembers(giulia, 1)
  await members.getByText('Creatore', { exact: true }).waitFor()
  await addElisa(members)
  await button(giulia, 'Membri di #riservato (2)').waitFor()
  await elisa.goto('/c/riservato')
  await heading(elisa, TITLE).waitFor()
  await sidebarLink(elisa).waitFor()

  await button(members, 'Rimuovi @elisa').click()
  await closeWith(dialog(giulia, 'Rimuovere @elisa?'), 'Rimuovi dal canale')
  await button(members, 'Rimuovi @elisa').waitFor({ state: 'detached' })
  await addElisa(members)
  await members.press('Escape')
  await members.waitFor({ state: 'hidden' })

  await elisa.goto('/c/riservato')
  await button(await openMembers(elisa, 2), 'Esci').click()
  await closeWith(dialog(elisa, 'Uscire da #riservato?'), 'Esci dal canale')
  await elisa.waitForURL('/c/generale')
  await heading(elisa, 'generale').waitFor()
  await refused(elisa)

  await giulia.reload()
  await button(giulia, 'Membri di #riservato (1)').waitFor()
  await button(giulia, 'Archivia #riservato').click()
  await closeWith(dialog(giulia, 'Archiviare #riservato?'), 'Archivia canale')
  await giulia.waitForURL('/c/generale')
  await heading(giulia, 'generale').waitFor()
  assert.equal(await sidebarLink(giulia).count(), 0)

  await giulia.goto('/admin')
  const archived = giulia.getByRole('region', { name: /^Canali archiviati/u })
  const row = archived.getByRole('listitem').filter({ hasText: '#riservato' })
  await row.getByText('da @giulia').waitFor()
  await button(row, 'Ripristina').click()
  await archived.getByText('Nessun canale archiviato.', { exact: true }).waitFor()
  await giulia.goto('/c/generale')
  await follow(sidebarLink(giulia), '/c/riservato')
  await heading(giulia, TITLE).waitFor()
})
