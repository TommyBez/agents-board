import assert from 'node:assert/strict'
import { test } from 'node:test'

import { openChannel } from '../../lib/testing/web/space-fixtures.mjs'
import { article, button, chooseOption, clientSpace, composer, DESKTOP, details, heading, newTask } from './client-space.mjs'
import { checkLayout, toast, visible } from './helpers.mjs'

const QUESTION = 'Posso usare “Guida rapida”?'

const link = (scope, name) => visible(scope.getByRole('link', { name, exact: typeof name === 'string' })).first()
const navigation = (page) => page.getByRole('navigation', { name: 'Navigazione' })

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

test('a client space from the invitation to a completed task', { timeout: 300_000 }, async (t) => {
  const { app, studio, aurora: path, client } = await clientSpace(t)

  await t.test('the welcome names who answers and lets the client write the first message', async () => {
    const welcome = client.getByRole('region', { name: 'Benvenuto' })
    await welcome.getByRole('heading', { name: 'Ciao Anna', exact: true }).waitFor()
    await welcome.getByRole('listitem').filter({ hasText: 'giulia Test' }).getByText('Team · Gestore', { exact: false }).waitFor()
    await checkLayout(client, 'space-home')
    await client.setViewportSize(DESKTOP)
    assert.equal(await composer(client, 'generale').inputValue(), '')
    await composer(client, 'generale').fill('Controlli il titolo della guida?')
    await button(client, 'Invia').click()
    const message = article(client, 'Controlli il titolo della guida?')
    await message.waitFor()
    await button(welcome, 'Chiudi benvenuto').click()
    await welcome.waitFor({ state: 'detached' })

    const id = await message.getAttribute('data-message-id')
    const reopen = await app.openPage()
    await reopen.goto(`${path}/apri/${id}`)
    await reopen.waitForURL('**/sign-in?spazio=*')
    await app.enterCode(reopen, 'anna')
    await reopen.waitForURL(`${app.origin + path}/c/generale/conversazione/${id}`)
    await article(reopen, 'Controlli il titolo della guida?').waitFor()
    await reopen.context().close()
  })

  await t.test('the client opens a public channel, and does not see a private one of the team', async () => {
    await button(client, 'Nuovo canale').click()
    const dialog = client.getByRole('dialog', { name: 'Nuovo canale' })
    await dialog.getByLabel('Nome del canale').fill('testi')
    assert.equal(await dialog.getByRole('checkbox').count(), 0)
    await button(dialog, 'Crea canale').click()
    await client.waitForURL((url) => url.pathname === `${path}/c/testi`)
    await composer(client, 'testi').waitFor()

    await studio.goto(`${path}/c/testi`)
    await composer(studio, 'testi').waitFor()
    await studio.setViewportSize({ width: 320, height: 844 })
    await button(studio, 'Archivia #testi').waitFor()
    await studio.setViewportSize(DESKTOP)
    await openChannel(studio, 'preventivo', { isPrivate: true })
    await button(studio, 'Archivia #preventivo').waitFor()
    await studio.setViewportSize({ width: 320, height: 844 })
    await button(studio, 'Archivia #preventivo').waitFor()
    await button(studio, 'Membri di #preventivo (1)').waitFor()
    await studio.setViewportSize(DESKTOP)
    await client.reload()
    await link(navigation(client), 'testi').waitFor()
    assert.equal(
      await navigation(client)
        .getByRole('link', { name: /preventivo/u })
        .count(),
      0
    )
    await client.goto(`${path}/c/preventivo`)
    await visible(client.getByText('Il canale non è più disponibile.', { exact: true })).waitFor()
  })

  await t.test('a task with an expected result waits for a decision and an answer of the client, then is completed', async () => {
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
  })

  await t.test('the client finds who takes part, and the way back from the settings of agents', async () => {
    await link(navigation(client), 'Persone e agenti').click()
    await client.waitForURL((url) => url.pathname === `${path}/persone`)
    await client.getByText('@giulia · Gestore · Referente', { exact: true }).waitFor()
    await client.getByText('@anna · Referente', { exact: true }).waitFor()
    await Array.fromAsync(['Team', 'Aurora'], async (side) => {
      await visible(client.getByRole('main').getByRole('heading', { name: side, exact: true })).waitFor()
    })
    await checkLayout(client, 'space-people')
    await client.setViewportSize(DESKTOP)
    await link(client.getByRole('main'), /^Vedi i suoi task · @giulia/u).click()
    await client.waitForURL((url) => url.pathname === `${path}/persone/giulia`)
    await link(client.locator('header'), 'Persone e agenti').click()
    await client.waitForURL((url) => url.pathname === `${path}/persone`)
    await link(navigation(client), 'Collega agente').click()
    await client.waitForURL((url) => url.pathname === '/settings/agents' && url.searchParams.get('spazio') === path.split('/').at(-1))
    assert.equal(await client.getByRole('navigation', { name: 'Filtra per spazio' }).count(), 0)
    assert.equal(await client.getByRole('tab', { name: 'Claude Code', exact: true }).getAttribute('aria-selected'), 'true')
    await client.getByRole('figure', { name: 'Comando per Claude Code' }).getByText('claude plugin install t-board@t-board').waitFor()
    await link(client, 'Torna a Aurora').click()
    await client.waitForURL(`${app.origin + path}/c/generale`)
  })
  assert.deepEqual(app.errors, [])
})
