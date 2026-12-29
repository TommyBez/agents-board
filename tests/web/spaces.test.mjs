import assert from 'node:assert/strict'
import { test } from 'node:test'

import { accept, draft, openChannel, review, send } from '../../lib/testing/web/space-fixtures.mjs'
import { checkLayout, db, toast, visible, workspace } from './helpers.mjs'

const DESKTOP = { width: 1440, height: 940 }
const QUESTION = 'Posso usare “Guida rapida”?'

const button = (scope, name) => visible(scope.getByRole('button', { name, exact: true })).first()
const link = (scope, name) => visible(scope.getByRole('link', { name, exact: typeof name === 'string' })).first()
const heading = (page, name) => visible(page.getByRole('heading', { name, exact: true })).first()
const navigation = (page) => page.getByRole('navigation', { name: 'Navigazione' })
const composer = (page, channel) => visible(page.getByRole('textbox', { name: `Scrivi in #${channel}…` }))
const article = (page, text) => visible(page.getByRole('article').filter({ hasText: text })).first()
const details = (page) => visible(page.getByRole('region', { name: 'Dettagli task' }))

const chooseOption = async (page, name) => {
  await button(details(page), 'Opzioni task').click()
  await page.getByRole('menuitem', { name, exact: true }).click()
  return page.getByRole('dialog', { name, exact: true })
}

const newTask = async (page, channel, { text, expected, assignee }) => {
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
  await article(studio, 'No, solo in italiano.').waitFor()
}

const manageParticipants = async (app, studio, path) => {
  await studio.goto(`${path}/accessi`)
  await studio.getByText('Invita persona', { exact: true }).click()
  const address = studio.getByLabel('Indirizzo email').first()
  await address.fill('anna@example.test')
  await review(studio, 'Team')
  await studio.getByRole('alert').filter({ hasText: 'Questa persona fa già parte dello spazio.' }).waitFor()
  assert.equal(await address.inputValue(), 'anna@example.test')
  const carla = await accept(app, db, await send(app, studio, 'Aurora', 'carla@example.test'), 'carla', 'Carla', path)
  await studio.reload()
  const participant = studio
    .locator('li')
    .filter({ has: studio.getByText('Gestisci accesso') })
    .filter({ hasText: 'Carla' })
  const manage = async (name, confirm, acknowledge = false) => {
    if (!(await participant.locator('details').evaluate((element) => element.open))) {
      await participant.getByText('Gestisci accesso').click()
    }
    await button(participant, name).click()
    if (confirm) {
      await (acknowledge ? participant.getByRole('checkbox', { name: confirm }).check() : participant.getByText(confirm).waitFor())
      await button(participant, 'Conferma').click()
    }
  }
  await manage('Nomina referente', /Le decisioni in sospeso/u)
  await participant.getByText(/Referente cliente/u).waitFor()
  await manage('Disabilita collegamenti', /Revoca tutti i suoi agenti/u)
  await button(participant, 'Consenti collegamenti').waitFor()
  await carla.goto('/settings/agents')
  await carla.getByText('Collegamenti disabilitati dal gestore.').waitFor()
  assert.equal(await carla.getByText('Collega il tuo primo agente').count(), 0)
  await manage('Consenti collegamenti')
  await button(participant, 'Disabilita collegamenti').waitFor()
  await carla.reload()
  await carla.getByText('Collega il tuo primo agente', { exact: true }).waitFor()
  await manage('Rimuovi dallo spazio', /^Rimuovi @/u, true)
  await participant.waitFor({ state: 'detached' })
  await carla.goto('/')
  await carla.waitForURL('**/spazi')
  await carla.getByRole('heading', { name: 'Non hai spazi attivi' }).waitFor()
  const { rows } = await db.$client.query(`SELECT "suspendedAt" FROM "user" WHERE email = 'carla@example.test'`)
  assert.deepEqual(rows, [{ suspendedAt: null }])
  await carla.context().close()
}

test('a client space from the invitation to a completed task', { timeout: 300_000 }, async (t) => {
  const app = await workspace(t, ['giulia'])
  const studio = await app.signIn('giulia')
  const path = await draft(studio, 'Aurora')
  const client = await accept(app, db, await send(app, studio, 'Aurora', 'anna@example.test'), 'anna', 'Anna', path)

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
    const task = await newTask(client, `${path}/c/testi`, {
      text: 'Riscrivi il titolo della guida',
      expected: 'Un titolo breve',
      assignee: /@giulia/u,
    })
    await studio.goto(task)
    await visible(studio.getByText('Risultato atteso · Un titolo breve')).first().waitFor()
    await ask(studio)
    await heading(client, QUESTION).waitFor()
    await details(client).getByText('Decidi tu', { exact: true }).waitFor()
    await details(client).getByText('@anna · Aurora', { exact: true }).waitFor()
    assert.equal(await button(client, 'Ritira la richiesta').count(), 0)
    await checkLayout(client, 'space-decision')
    await client.setViewportSize(DESKTOP)
    await button(details(studio), 'Ritira la richiesta').click()
    await details(studio).getByRole('checkbox', { name: 'Il task torna da fare, senza una decisione.' }).check()
    await button(details(studio), 'Conferma').click()
    await heading(client, QUESTION).waitFor({ state: 'detached' })

    await button(details(studio), 'Prendi in carico').click()
    const question = await chooseOption(studio, 'Fai una domanda')
    await question.getByLabel('Che cosa ti serve sapere?').fill('Il titolo va anche in inglese?')
    await button(question, 'Fai una domanda').click()
    await visible(details(client).getByText('Il titolo va anche in inglese?', { exact: true }))
      .first()
      .waitFor()
    await answerTask(client, studio)

    await ask(studio)
    await details(client).getByText('Confermo la proposta', { exact: true }).click()
    await button(details(client), 'Rispondi e riprendi').click()
    await toast(client, 'Risposta registrata. Il task può ripartire.').waitFor()
    await button(details(studio), 'Prendi in carico').click()
    await button(details(studio), 'Completa').click()
    const complete = studio.getByRole('dialog', { name: 'Completa task' })
    await complete.getByPlaceholder('Risultato o link…').fill('Titolo rivisto · Guida rapida')
    await button(complete, 'Completa task').click()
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

  await t.test('the manager changes who takes part, and archives only without open tasks', async () => {
    await newTask(studio, `${path}/c/generale`, { text: 'Approva la copertina', expected: 'Un sì o un no', assignee: /@anna/u })
    await manageParticipants(app, studio, path)
    assert.equal(await studio.getByRole('button', { name: 'Archivia spazio' }).count(), 0)
    await studio.getByText('Per archiviare, concludi o annulla il task aperto.', { exact: false }).waitFor()
    await link(studio, 'Vedi i task aperti').click()
    await studio.getByText('Assegnati (1)', { exact: true }).click()
    const open = link(studio, /Approva la copertina.*@anna/u)
    await open.waitFor()
    await checkLayout(studio, 'space-access')
    await studio.setViewportSize(DESKTOP)
    await open.click()
    await studio.waitForURL((url) => url.pathname.startsWith(`${path}/c/generale/conversazione/`))
    const cancel = await chooseOption(studio, 'Annulla task')
    await button(cancel, 'Annulla task').click()
    await details(studio).getByText('Annullato', { exact: true }).waitFor()
    await studio.goto(`${path}/accessi`)
    await button(studio, 'Archivia spazio').click()
    await studio.getByRole('checkbox', { name: /I messaggi programmati vengono annullati/u }).check()
    await button(studio, 'Conferma').click()
    await heading(studio, 'Stato dello spazio · Archiviato').waitFor()
  })

  await t.test('an archived space, one that does not exist and a missing conversation are not available', async () => {
    await Array.fromAsync([path, `/spazi/s-${'0'.repeat(24)}`, `${path}/apri/m-missing`], async (address) => {
      await client.goto(address)
      await heading(client, 'Pagina non disponibile').waitFor()
    })
  })
  assert.deepEqual(app.errors, [])
})
