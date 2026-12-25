import assert from 'node:assert/strict'
import { test } from 'node:test'

import { connect } from '../../lib/testing/web/agent.mjs'
import { button, choose, closeWith, dialog, follow, heading, link, visible } from '../../lib/testing/web/page.mjs'
import { checkLayout, workspace, write } from './helpers.mjs'

test('tasks are planned, edited, canceled, retried, converted and completed from their dialogs', { timeout: 300_000 }, async (t) => {
  const app = await workspace(t)
  const page = await app.signIn('giulia')
  const details = page.getByRole('region', { name: 'Dettagli task' })
  const state = (name) => details.getByText(name, { exact: true })
  const tab = (count) => page.getByRole('link', { name: new RegExp(`^Task\\s*${count}$`, 'u') })
  const composer = dialog(page, 'Nuovo task')
  const text = composer.getByLabel('Cosa c’è da fare?')

  await page.keyboard.press('ControlOrMeta+Shift+Enter')
  await text.fill('Preparare la demo')
  await composer.getByRole('combobox', { name: 'Canale' }).filter({ hasText: 'generale' }).waitFor()
  await follow(button(composer, 'Crea task'), '/c/generale/task/conversazione/*')
  const first = page.url().split('/').pop()
  await state('Da fare').waitFor()
  await tab(1).waitFor()
  assert.equal(await tab(1).getAttribute('aria-current'), 'page')

  const picker = page.waitForRequest((request) => new URL(request.url()).pathname === '/api/tasks')
  await page.keyboard.press('ControlOrMeta+Shift+Enter')
  await text.fill('Registrare il video')
  const pickerRequest = await picker
  assert.equal(new URL(pickerRequest.url()).searchParams.get('channel'), 'generale')
  await choose(composer.getByRole('combobox', { name: 'Dipendenze' }), 'Preparare la demo')
  await composer.getByText('Dopo', { exact: true }).waitFor()
  await follow(button(composer, 'Crea task'), '/c/generale/task/conversazione/*')
  await details.getByText('Preparare la demo').waitFor()
  await tab(2).waitFor()

  await choose(button(details, 'Opzioni task'), 'Modifica dettagli', 'menuitem')
  const fields = dialog(page, 'Modifica dettagli')
  await fields.getByLabel('Progetto').fill('Apollo 100%')
  await closeWith(fields, 'Salva')
  const projectShown = async () => {
    await heading(page, 'Apollo 100%').waitFor()
    await visible(page.getByText('Registrare il video')).first().waitFor()
    await page.waitForFunction(() => document.title === 'Apollo 100% — T-Board')
  }
  await follow(link(details, 'Apollo 100%'), '/progetti/Apollo%20100%25')
  await projectShown()
  await page.reload()
  await projectShown()
  await page.goBack()
  await page.waitForURL('/c/generale/task/conversazione/*')

  const assign = dialog(page, 'Assegna task')
  const assignee = assign.getByRole('combobox', { name: 'Assegna a' })
  await details.getByTitle('Cambia responsabile').click()
  await choose(assignee, /@elisa/u)
  await closeWith(assign, 'Salva')
  await details.getByTitle('Cambia responsabile').click()
  assert.match(await assignee.textContent(), /elisa/u)
  await closeWith(assign, 'Indietro')

  await choose(button(details, 'Opzioni task'), 'Annulla task', 'menuitem')
  await closeWith(dialog(page, 'Annulla task'), 'Annulla task')
  await state('Annullato').waitFor()
  await tab(1).waitFor()

  const agent = await connect(app, await app.signIn('elisa'), 'collaudo')
  const { claim } = await agent('claim_task', { id: first })
  await agent('fail_task', { id: first, epoch: claim.epoch, reason: 'Manca il materiale' })
  await page.goto(`/c/generale/task/conversazione/${first}`)
  await state('Fallito').waitFor()
  await button(details, 'Riapri').click()
  await state('Da fare').waitFor()

  await button(page, 'Nuovo task').click()
  await text.fill('Bozza da recuperare')
  await closeWith(composer, 'Elimina bozza')
  await button(page, 'Annulla').click()
  assert.equal(await text.inputValue(), 'Bozza da recuperare')
  await closeWith(composer, 'Elimina bozza')

  await page.goto('/c/generale/task')
  const layout = (name) => page.getByRole('button', { name, exact: true, pressed: true })
  await layout('Kanban').waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await layout('Elenco').waitFor()
  await checkLayout(page, 'task-board')
  await layout('Kanban').waitFor()

  await follow(link(page, 'Messaggi'), '/c/generale')
  const message = await write(page, 'Da trasformare in task')
  await message.hover()
  await button(message, 'Trasforma in task').click()
  const id = await message.getAttribute('data-message-id')
  await follow(button(dialog(page, 'Trasforma in task'), 'Crea task'), `/c/generale/conversazione/${id}`)

  await button(details, 'Prendi in carico').click()
  await state('In corso').waitFor()
  await button(details, 'Completa').click()
  const complete = dialog(page, 'Completa task')
  await complete.getByPlaceholder('Risultato o link…').fill('Fatto in prova')
  await button(complete, 'Completa task').click()
  await state('Fatto').waitFor()
  await tab(1).waitFor()
})
