import assert from 'node:assert/strict'
import { test } from 'node:test'

import { board } from '@vercel/board'

import { connect } from '../../lib/testing/web/agent.mjs'
import { checkLayout, focused, toast, visible, workspace } from './helpers.mjs'

const button = (scope, name) => visible(scope.getByRole('button', { name, exact: true })).first()
const menuItem = (page, name) => page.getByRole('menuitem', { name, exact: true })

const openTask = async (page, id, channel = 'generale') => {
  await page.goto(`/spazi/interno/c/${channel}/task/conversazione/${id}`)
  return page.getByRole('region', { name: 'Dettagli task' })
}

const choose = async (details, option, detail, submit) => {
  await details.getByText(option, { exact: true }).click()
  await details.getByLabel(detail.label).fill(detail.text)
  await button(details, submit).click()
}

test('a stopped task waits for the person it names', { timeout: 300_000 }, async (t) => {
  const app = await workspace(t, ['giulia', 'elisa'])
  const [manager, colleague] = await Promise.all([app.memberPage('giulia'), app.memberPage('elisa')])
  const agent = await connect(app, await colleague.context().newPage(), 'collaudo')
  await Promise.all([manager.clock.install(), colleague.clock.install()])

  await t.test('the manager answers a decision asked by an agent in Interno', async () => {
    const { task, claim } = await agent('create_task', { channel: 'generale', text: 'Pubblicare il listino', claim: true })
    const { id } = task
    await agent('request_decision', {
      id,
      epoch: claim.epoch,
      side: 'team',
      question: 'Pubblico anche i prezzi?',
      consequence: 'Li leggono tutti.',
    })

    const [atColleague, atManager] = await Promise.all([openTask(colleague, id), openTask(manager, id)])
    await atColleague.getByText('Attende decisione da @giulia', { exact: true }).waitFor()
    assert.equal(await atColleague.getByRole('radio').count(), 0)
    assert.equal(await button(atColleague, 'Sblocca').count(), 0)
    await button(atColleague, 'Opzioni task').click()
    await menuItem(colleague, 'Presenta un’altra versione').waitFor()
    assert.equal(await menuItem(colleague, 'Modifica dettagli').count(), 0)
    await colleague.keyboard.press('Escape')

    await atManager.getByText('Decidi tu', { exact: true }).waitFor()
    await atManager.getByRole('heading', { name: 'Pubblico anche i prezzi?', exact: true }).waitFor()
    await checkLayout(manager, 'interno-decision')
    await manager.setViewportSize({ width: 1440, height: 940 })
    await choose(atManager, 'Procedi con limiti', { label: 'Quali limiti?', text: 'Solo i totali' }, 'Rispondi e riprendi')
    await toast(manager, 'Risposta registrata. Il task può ripartire.').waitFor()
    await atManager.getByText('Da fare', { exact: true }).waitFor()
    await colleague.clock.fastForward(1000)
    await atColleague.getByText('Da fare', { exact: true }).waitFor()
    await colleague.getByText('Procedi solo entro questi limiti — Solo i totali').first().waitFor()

    await button(atColleague, 'Prendi in carico').click()
    await button(atColleague, 'Opzioni task').click()
    await menuItem(colleague, 'Chiedi una decisione').click()
    const request = colleague.getByRole('dialog', { name: 'Chiedi una decisione' })
    await focused(colleague, request.getByLabel('Domanda'))
    await request.getByText('Decide @giulia · Team', { exact: true }).waitFor()
    await request.getByLabel('Domanda').fill('Lo pubblico oggi?')
    await request.getByLabel('Che cosa succede se conferma?').fill('È in linea da stasera.')
    await checkLayout(colleague, 'interno-decision-request')
    await colleague.setViewportSize({ width: 1440, height: 940 })
    await button(request, 'Chiedi e sospendi il task').click()
    await request.waitFor({ state: 'hidden' })
    await toast(colleague, 'Task fermo fino alla decisione.').waitFor()
    await manager.clock.fastForward(1000)
    await atManager.getByRole('heading', { name: 'Lo pubblico oggi?', exact: true }).waitFor()
    await choose(atManager, 'Chiedi modifiche', { label: 'Cosa va cambiato?', text: 'Meglio lunedì' }, 'Richiedi modifiche')
    await toast(manager, 'Modifiche richieste. Il task resta fermo.').waitFor()
    await colleague.clock.fastForward(1000)
    await atColleague.getByText('Serve una nuova proposta', { exact: true }).waitFor()
    await button(atColleague, 'Opzioni task').click()
    await menuItem(colleague, 'Presenta un’altra versione').click()
    const revision = colleague.getByRole('dialog', { name: 'Presenta un’altra versione' })
    assert.equal(await revision.getByLabel('Domanda').inputValue(), 'Lo pubblico oggi?')
    await revision.getByLabel('Domanda').fill('Lo pubblico lunedì?')
    await button(revision, 'Invia nuova proposta').click()
    await manager.clock.fastForward(1000)
    await atManager.getByRole('heading', { name: 'Lo pubblico lunedì?', exact: true }).waitFor()
    await button(atColleague, 'Ritira la richiesta').click()
    await atColleague.getByRole('checkbox', { name: 'Il task torna da fare, senza una decisione.' }).check()
    await button(atColleague, 'Conferma').click()
    await toast(colleague, 'Richiesta ritirata. Il task è di nuovo da fare.').waitFor()
    await atColleague.getByText('Da fare', { exact: true }).waitFor()

    await manager.clock.fastForward(1000)
    await button(atManager, 'Prendi in carico').click()
    await button(atManager, 'Opzioni task').click()
    await menuItem(manager, 'Fai una domanda').waitFor()
    assert.equal(await menuItem(manager, 'Chiedi una decisione').count(), 0)
  })

  await t.test('the creator answers a question and the task is ready', async () => {
    const reviewer = await connect(app, await manager.context().newPage(), 'revisione')
    const { task } = await agent('create_task', { channel: 'generale', text: 'Tradurre la guida' })
    const { id } = task
    const { claim } = await reviewer('claim_task', { id })
    await reviewer('block_task', { id, epoch: claim.epoch, question: 'In quale lingua?' })

    const atColleague = await openTask(colleague, id)
    await atColleague.getByText('Attende risposta da @elisa', { exact: true }).first().waitFor()
    await atColleague.getByText('In quale lingua?', { exact: true }).waitFor()
    await button(atColleague, 'Rispondi e sblocca').click()
    const answer = colleague.getByRole('dialog', { name: 'Rispondi e sblocca' })
    await answer.getByLabel('Risposta nella conversazione').fill('In inglese.')
    await button(answer, 'Rispondi e sblocca').click()
    await answer.waitFor({ state: 'hidden' })
    await atColleague.getByText('Da fare', { exact: true }).waitFor()
    await colleague.getByRole('article').getByText('In inglese.', { exact: true }).waitFor()

    await button(atColleague, 'Prendi in carico').click()
    await button(atColleague, 'Opzioni task').click()
    await menuItem(colleague, 'Fai una domanda').click()
    const question = colleague.getByRole('dialog', { name: 'Fai una domanda' })
    await question.getByLabel('Che cosa ti serve sapere?').fill('Chi la rilegge?')
    await button(question, 'Fai una domanda').click()
    await atColleague.getByText('Attende risposta da @giulia', { exact: true }).first().waitFor()
    const atManager = await openTask(manager, id)
    await button(atManager, 'Sblocca').click()
    await colleague.clock.fastForward(1000)
    await atColleague.getByText('Da fare', { exact: true }).waitFor()
  })

  await t.test('a task whose text changed says so in Italian, in a list and as a dependency', async () => {
    process.env.BOARD_URL = app.boardUrl
    const team = board({})
    const { id, revision } = await team.as('elisa').post('generale', 'Controllare i prezzi di gennaio')
    await team.as('giulia').tasks.create({ re: id })
    await team.as('elisa').edit(id, 'Controllare i prezzi di febbraio', { revision })
    await manager.goto('/spazi/interno/c/generale/task')
    const card = visible(manager.getByRole('link', { name: /Controllare i prezzi di febbraio/u })).first()
    await card.getByText('Testo modificato', { exact: true }).waitFor()
    assert.doesNotMatch(await card.textContent(), /edited/u)
    const { task: next } = await agent('create_task', { channel: 'generale', text: 'Stampare il listino', needs: [id] })
    const details = await openTask(manager, next.id)
    await details
      .getByRole('link', { name: /Controllare i prezzi/u })
      .getByText('Testo modificato', { exact: true })
      .waitFor()
  })

  await t.test('where the manager does not read, only a question is available', async () => {
    await agent('create_channel', { name: 'colloqui', private: true })
    const { task } = await agent('create_task', { channel: 'colloqui', text: 'Scegliere le domande' })
    const atColleague = await openTask(colleague, task.id, 'colloqui')
    await button(atColleague, 'Prendi in carico').click()
    await button(atColleague, 'Opzioni task').click()
    assert.equal(await menuItem(colleague, 'Chiedi una decisione').count(), 0)
    await menuItem(colleague, 'Fai una domanda').click()
    await colleague.getByRole('dialog', { name: 'Fai una domanda' }).getByLabel('Che cosa ti serve sapere?').waitFor()
  })
  assert.deepEqual(app.errors, [])
})
