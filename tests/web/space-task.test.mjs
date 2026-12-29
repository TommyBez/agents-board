import assert from 'node:assert/strict'
import { test } from 'node:test'

import { openChannel } from '../../lib/testing/web/space-fixtures.mjs'
import { article, button, chooseOption, clientSpace, DESKTOP, details, heading, newTask } from './client-space.mjs'
import { checkLayout, toast, visible } from './helpers.mjs'

const QUESTION = 'Posso usare “Guida rapida”?'

const ask = async (page) => {
  await button(details(page), 'Prendi in carico').click()
  const request = await chooseOption(page, 'Chiedi una decisione')
  await request.getByText('Decide @anna · Aurora', { exact: true }).waitFor()
  await request.getByLabel('Domanda').fill(QUESTION)
  await request.getByLabel('Che cosa succede se conferma?').fill('Userò la versione concordata nella bozza.')
  await button(request, 'Chiedi e sospendi il task').click()
  await request.waitFor({ state: 'hidden' })
}

const answerTask = async (client, studio) => {
  await button(details(client), 'Rispondi e sblocca').click()
  const answer = client.getByRole('dialog', { name: 'Rispondi e sblocca' })
  await answer.getByLabel('Risposta nella conversazione').fill('No, solo in italiano.')
  await button(answer, 'Rispondi e sblocca').click()
  await answer.waitFor({ state: 'hidden' })
  await studio.clock.fastForward(1000)
  await article(studio, 'No, solo in italiano.').waitFor()
}

test(
  'a task with an expected result waits for a decision and an answer of the client, then is completed',
  { timeout: 240_000 },
  async (t) => {
    const { app, studio, aurora: path, client } = await clientSpace(t)
    await openChannel(client, 'testi')
    await Promise.all([client.clock.install(), studio.clock.install()])
    const task = await newTask(client, `${path}/c/testi`, {
      text: 'Riscrivi il titolo della guida',
      expected: 'Un titolo breve',
      assignee: /@giulia/u,
    })
    await studio.goto(task)
    await visible(studio.getByText('Risultato atteso · Un titolo breve')).first().waitFor()
    await ask(studio)
    await client.clock.fastForward(1000)
    await heading(client, QUESTION).waitFor()
    await details(client).getByText('Decidi tu', { exact: true }).waitFor()
    await details(client).getByText('@anna · Aurora', { exact: true }).waitFor()
    assert.equal(await button(client, 'Ritira la richiesta').count(), 0)
    await checkLayout(client, 'space-decision')
    await client.setViewportSize(DESKTOP)
    await button(details(studio), 'Ritira la richiesta').click()
    await details(studio).getByRole('checkbox', { name: 'Il task torna da fare, senza una decisione.' }).check()
    await button(details(studio), 'Conferma').click()
    await client.clock.fastForward(1000)
    await heading(client, QUESTION).waitFor({ state: 'detached' })

    await button(details(studio), 'Prendi in carico').click()
    const question = await chooseOption(studio, 'Fai una domanda')
    await question.getByLabel('Che cosa ti serve sapere?').fill('Il titolo va anche in inglese?')
    await button(question, 'Fai una domanda').click()
    await client.clock.fastForward(1000)
    await visible(details(client).getByText('Il titolo va anche in inglese?', { exact: true }))
      .first()
      .waitFor()
    await answerTask(client, studio)

    await ask(studio)
    await client.clock.fastForward(1000)
    await details(client).getByText('Confermo la proposta', { exact: true }).click()
    await button(details(client), 'Rispondi e riprendi').click()
    await toast(client, 'Risposta registrata. Il task può ripartire.').waitFor()
    await studio.clock.fastForward(1000)
    await button(details(studio), 'Prendi in carico').click()
    await button(details(studio), 'Completa').click()
    const complete = studio.getByRole('dialog', { name: 'Completa task' })
    await complete.getByPlaceholder('Risultato o link…').fill('Titolo rivisto · Guida rapida')
    await button(complete, 'Completa task').click()
    await client.clock.fastForward(1000)
    await details(client).getByText('Fatto', { exact: true }).waitFor()
    await details(client).getByText('Titolo rivisto · Guida rapida', { exact: true }).waitFor()
    await checkLayout(client, 'space-result')
    await client.setViewportSize(DESKTOP)
    assert.deepEqual(app.errors, [])
  }
)
