import assert from 'node:assert/strict'
import { test } from 'node:test'

import { board } from '@vercel/board'

import { connect } from '../../lib/testing/web/agent.mjs'
import { accept, button, draft, openChannel, send } from '../../lib/testing/web/space-fixtures.mjs'
import { checkLayout, db, toast, visible, workspace } from './helpers.mjs'

const SECRET = 'Listino riservato di Boreale'
const DRAFT = 'Bozza per Aurora'
const DESKTOP = { width: 1440, height: 940 }

const composer = (page, channel = 'generale') => visible(page.getByRole('textbox', { name: `Scrivi in #${channel}…` }))
const article = (page, text) => visible(page.getByRole('article').filter({ hasText: text })).first()
const missing = (page) => visible(page.getByRole('heading', { name: 'Pagina non disponibile', exact: true }))

const changeAddress = async (page, path) => {
  await page.evaluate((address) => {
    window.next.router.push(address)
  }, path)
  await page.waitForURL((url) => url.pathname === path)
}

const post = async (page, text, channel) => {
  await composer(page, channel).fill(text)
  await visible(button(page, 'Invia')).click()
  await visible(page.getByText(text, { exact: true }))
    .first()
    .waitFor()
}

const tabTo = async (page, target, presses = 100) => {
  if (await target.evaluate((element) => element === document.activeElement)) {
    return
  }
  assert.ok(presses > 0, `The keyboard does not reach ${target}`)
  await page.keyboard.press('Tab')
  await tabTo(page, target, presses - 1)
}

const announced = (page, channel, readers) =>
  visible(page.getByRole('textbox', { name: `Scrivi in #${channel}…`, description: readers, exact: true }))

const attach = async (page, name, text) => {
  await page
    .getByRole('main')
    .locator('input[type="file"]')
    .setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) })
  await visible(page.getByRole('list', { name: 'Allegati' }).getByText(name)).waitFor()
}

const foundBy = async (page, text) => {
  await page.keyboard.press('ControlOrMeta+k')
  const search = page.getByRole('dialog', { name: 'Cerca in T-Board' })
  await search.getByPlaceholder('Cerca messaggi, canali, persone…').fill(text)
  await search.getByRole('option').filter({ hasText: text }).first().waitFor()
  const results = await search.getByRole('listbox').textContent()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await search.waitFor({ state: 'hidden' })
  return results
}

const mentionable = async (page) => {
  await visible(page.getByRole('main').getByRole('button', { name: 'Menziona qualcuno', exact: true })).click()
  const people = page.getByRole('listbox', { name: 'Persone e agenti da menzionare' })
  await people.getByRole('option').first().waitFor()
  const names = await people.textContent()
  await page.keyboard.press('Escape')
  await people.waitFor({ state: 'hidden' })
  await composer(page, 'testi').fill('')
  return names
}

test('two client spaces stay apart for a person of both and for a client of one', { timeout: 480_000 }, async (t) => {
  const app = await workspace(t, ['giulia'])
  const studio = await app.signIn('giulia')
  const aurora = await draft(studio, 'Aurora')
  const invitation = await send(app, studio, 'Aurora', 'anna@example.test')
  const client = await accept(app, db, invitation, 'anna', 'Anna', aurora)
  const boreale = await draft(studio, 'Boreale')
  const [here, there] = [`${aurora}/c/generale`, `${boreale}/c/generale`]

  await t.test('a Boreale conversation does not open under an Aurora address', async () => {
    await studio.goto(there)
    await post(studio, SECRET)
    const message = visible(studio.getByRole('article').filter({ hasText: SECRET })).first()
    await message.hover()
    await button(message, 'Rispondi').click()
    await studio.waitForURL((url) => url.pathname.startsWith(`${there}/conversazione/`))
    const panel = visible(studio.getByRole('region', { name: 'Conversazione' }))
    await panel.getByText(SECRET, { exact: true }).waitFor()
    const conversation = new URL(studio.url()).pathname.slice(boreale.length)
    const id = conversation.split('/').at(-1)

    await studio.goto(aurora + conversation)
    await panel.getByText('Conversazione non disponibile.', { exact: true }).waitFor()
    assert.equal(await studio.getByText(SECRET).count(), 0)
    await studio.goto(`${aurora}/apri/${id}`)
    await missing(studio).waitFor()

    await client.goto(aurora + conversation)
    await visible(client.getByText('Conversazione non disponibile.', { exact: true })).waitFor()
    await Array.fromAsync([boreale + conversation, there, '/spazi/interno/c/generale'], async (address) => {
      await client.goto(address)
      await missing(client).waitFor()
      assert.equal(await client.getByText(SECRET).count(), 0)
    })
  })

  await t.test('a client reads and writes on the common screens of their space', async () => {
    const listening = studio.waitForResponse((response) => new URL(response.url()).pathname === `/api${aurora}/activity` && response.ok())
    await studio.goto(here)
    await listening
    await client.goto(here)
    await post(client, 'Anna scrive in Aurora')
    await visible(studio.getByText('Anna scrive in Aurora', { exact: true }))
      .first()
      .waitFor()
    await checkLayout(client, 'client-channel')
    await client.setViewportSize(DESKTOP)
  })

  await t.test('a draft in #generale of Aurora is not in #generale of Boreale', async () => {
    await studio.goto(here)
    await composer(studio).fill(DRAFT)
    await changeAddress(studio, there)
    await visible(studio.getByText(SECRET, { exact: true }))
      .first()
      .waitFor()
    assert.equal(await composer(studio).inputValue(), '')
    await changeAddress(studio, here)
    await visible(studio.getByText('Anna scrive in Aurora', { exact: true }))
      .first()
      .waitFor()
    assert.equal(await composer(studio).inputValue(), DRAFT)
  })

  await t.test('changing space closes search', async () => {
    await studio.keyboard.press('ControlOrMeta+k')
    const search = studio.getByRole('dialog', { name: 'Cerca in T-Board' })
    await search.getByPlaceholder('Cerca messaggi, canali, persone…').fill('listino')
    await search.getByText('Nessun messaggio trovato.', { exact: true }).waitFor()
    await changeAddress(studio, there)
    await search.waitFor({ state: 'detached' })
    await studio.keyboard.press('ControlOrMeta+k')
    await search.getByPlaceholder('Cerca messaggi, canali, persone…').fill('listino')
    await search.getByRole('option').filter({ hasText: SECRET }).waitFor()
  })

  await t.test('going back to a space shows at once what was written there meanwhile', async () => {
    const listening = studio.waitForRequest((request) => {
      const { pathname, searchParams } = new URL(request.url())
      return pathname === `/api${aurora}/activity` && searchParams.has('after')
    })
    await studio.goto(here)
    await listening
    await changeAddress(studio, there)
    await article(studio, SECRET).waitFor()
    await post(client, 'Scritto mentre eri in Boreale')
    await studio.goBack()
    await studio.waitForURL((url) => url.pathname === here)
    await article(studio, 'Scritto mentre eri in Boreale').waitFor()
  })

  await t.test('the preview hides a private channel and every way of writing, and leaves no unread item read', async () => {
    const sidebar = studio.getByRole('navigation', { name: 'Navigazione' })
    const banner = studio.getByRole('complementary', { name: 'Anteprima' })
    const panel = visible(studio.getByRole('region', { name: 'Conversazione' }))
    const unread = visible(sidebar.getByRole('link', { name: /^Posta.*non letti/u }))
    await studio.goto(here)
    await openChannel(studio, 'riservato', { isPrivate: true })
    await post(studio, 'Solo per il Team', 'riservato')
    const hidden = await article(studio, 'Solo per il Team').getAttribute('data-message-id')
    await post(client, 'Rileggi il titolo, @giulia?')
    const asked = visible(client.getByRole('article').filter({ hasText: 'Rileggi il titolo' })).first()
    await asked.hover()
    await button(asked, 'Rispondi').click()
    await visible(client.getByRole('textbox', { name: 'Rispondi nella conversazione…' })).fill('È nel file della campagna')
    await button(visible(client.getByRole('region', { name: 'Conversazione' })), 'Invia').click()
    await unread.waitFor()

    await studio.goto(`${aurora}/accessi`)
    await button(studio, 'Vedi come il cliente').click()
    await studio.waitForURL((url) => url.pathname === here)
    await banner.getByText('Anteprima cliente · Aurora', { exact: true }).waitFor()
    const message = visible(studio.getByRole('article').filter({ hasText: 'Rileggi il titolo' })).first()
    await message.waitFor()
    await visible(sidebar.getByRole('link', { name: 'Progetti', exact: true })).waitFor()
    await visible(sidebar.getByRole('link', { name: 'Persone e agenti', exact: true })).waitFor()
    assert.equal(await sidebar.getByRole('link', { name: /riservato$|^Posta|^Il mio lavoro|^Programmati|^Accessi/u }).count(), 0)
    assert.equal(await studio.getByRole('region', { name: 'Benvenuto' }).count(), 0)
    await message.hover()
    const writing = /^Rispondi|^Aggiungi reazione|^Altre azioni|^Nuovo|^Invia|^Segui/u
    assert.equal(await visible(studio.getByRole('button', { name: writing })).count(), 0)
    assert.equal(await visible(studio.getByRole('textbox')).count(), 0)
    await checkLayout(studio, 'preview-channel')
    await studio.setViewportSize(DESKTOP)

    await message.getByRole('link', { name: /1 risposta/u }).click()
    await studio.waitForURL((url) => url.pathname.startsWith(`${here}/conversazione/`))
    await panel.getByText('Rileggi il titolo').first().waitFor()
    assert.equal(await visible(studio.getByRole('button', { name: writing })).count(), 0)
    assert.equal(await visible(studio.getByRole('textbox')).count(), 0)
    await Array.fromAsync(['posta', 'lavoro', 'programmati', 'c/riservato'], async (page) => {
      await studio.goto(`${aurora}/${page}`)
      await banner.waitFor()
      await visible(studio.getByText(/^Questa pagina non è disponibile\.$|^Il canale non è più disponibile\.$/u)).waitFor()
    })
    await studio.goto(`${aurora}/apri/${hidden}`)
    await studio.waitForURL((url) => url.pathname === `${aurora}/c/riservato/conversazione/${hidden}`)
    await visible(studio.getByText('Il canale non è più disponibile.', { exact: true })).waitFor()
    assert.equal(await studio.getByText('Solo per il Team').count(), 0)

    await button(banner, 'Esci').click()
    await studio.waitForURL((url) => url.pathname === `${aurora}/accessi`)
    await banner.waitFor({ state: 'detached' })
    await unread.waitFor()
    await visible(sidebar.getByRole('link', { name: /riservato$/u })).waitFor()
    await button(studio, 'Vedi come il cliente').waitFor()
  })

  await t.test('at 320 px, with the keyboard alone, the field says who will read in a public and in a private channel', async () => {
    const navigation = client.getByRole('navigation', { name: 'Navigazione' })
    await studio.goto(here)
    await openChannel(studio, 'trattativa', { isPrivate: true })
    await visible(button(studio, 'Membri di #trattativa (1)')).click()
    const members = studio.getByRole('dialog', { name: 'Membri di #trattativa' })
    await members.getByRole('combobox', { name: 'Aggiungi persona' }).click()
    await studio.getByRole('option', { name: 'Anna Rossi (@anna) · Aurora', exact: true }).click()
    await button(members, 'Aggiungi').click()
    await button(members, 'Rimuovi @anna').waitFor()
    await members.getByText('@anna · Aurora', { exact: true }).waitFor()
    await members.getByText('@giulia · Tu', { exact: true }).waitFor()

    await client.setViewportSize({ width: 320, height: 844 })
    await client.goto(here)
    const everyone = announced(client, 'generale', 'Lo leggono Team e Aurora')
    await everyone.waitFor()
    await tabTo(client, everyone)
    await tabTo(client, visible(button(client, 'Apri navigazione')))
    await client.keyboard.press('Enter')
    const place = visible(navigation.getByRole('link', { name: /trattativa$/u }))
    await place.waitFor()
    assert.equal(await navigation.getByRole('link', { name: /riservato$/u }).count(), 0)
    await tabTo(client, place)
    await client.keyboard.press('Enter')
    await client.waitForURL((url) => url.pathname === `${aurora}/c/trattativa`)
    const few = announced(client, 'trattativa', 'Privato · Anna, giulia')
    await few.waitFor()
    await checkLayout(client, 'audience-private-client')
    await client.setViewportSize({ width: 320, height: 844 })
    await tabTo(client, few)
    await client.keyboard.type('Solo per noi due')
    await client.keyboard.press('Enter')
    await article(client, 'Solo per noi due').waitFor()

    await client.setViewportSize(DESKTOP)
    await visible(button(client, 'Membri di #trattativa (2)')).click()
    const people = client.getByRole('dialog', { name: 'Membri di #trattativa' })
    await people.getByText('@anna · Aurora · Tu', { exact: true }).waitFor()
    assert.equal(await people.getByRole('combobox', { name: 'Aggiungi persona' }).count(), 0)
    await client.goto(`${aurora}/c/riservato`)
    await visible(client.getByText('Il canale non è più disponibile.', { exact: true })).waitFor()
  })

  await t.test('search, mentions, inbox, files and agents of Boreale never show Aurora', async () => {
    await studio.goto(`${boreale}/accessi`)
    const guest = await accept(app, db, await send(app, studio, 'Boreale', 'berto@example.test'), 'berto', 'Berto', boreale)
    const agents = [
      await connect(app, await guest.context().newPage(), 'atlante'),
      await connect(app, await studio.context().newPage(), 'revisione', { space: 'Boreale' }),
    ]
    const write = async (page, space, name) => {
      await page.goto(`${space}/c/generale`)
      await openChannel(page, 'testi')
      await attach(page, 'bozza.txt', `Solo per ${name}`)
      await post(page, `Albatros per ${name}, vero @giulia?`, 'testi')
      const message = article(page, `Albatros per ${name}`)
      const file = await message.getByRole('link', { name: /bozza\.txt/u }).getAttribute('href')
      return { id: await message.getAttribute('data-message-id'), file }
    }
    const inside = await write(guest, boreale, 'Boreale')
    const outside = await write(client, aurora, 'Aurora')

    await Array.fromAsync([guest, studio], async (page) => {
      await changeAddress(page, `${boreale}/c/testi`)
      await article(page, 'Albatros per Boreale').waitFor()
      assert.doesNotMatch(await foundBy(page, 'Albatros'), /Aurora|anna/iu)
      assert.doesNotMatch(await mentionable(page), /anna/iu)
      await page.goto(`${boreale}/posta`)
      await visible(page.getByRole('heading', { name: 'Posta', exact: true }))
        .first()
        .waitFor()
      assert.equal(await page.getByText('Albatros per Aurora').count(), 0)
    })
    await article(studio, 'Albatros per Boreale').waitFor()
    const downloads = await Promise.all([inside, outside].map(async ({ file }) => await guest.request.get(file)))
    assert.deepEqual(
      downloads.map((response) => response.status()),
      [200, 404]
    )

    const attachment = new URL(outside.file, app.origin).searchParams.get('file')
    await Array.fromAsync(agents, async (agent) => {
      const { threads } = await agent('search_messages', { text: 'Albatros' })
      assert.deepEqual(
        threads.map(({ root }) => root.id),
        [inside.id]
      )
      const { event } = await agent('wait_for_activity', { after: inside.id, timeoutSeconds: 1 })
      assert.equal(event, null)
      const answers = await Array.fromAsync(
        ['list_people', 'list_channels', 'read_inbox', 'list_mentions', 'get_briefing'],
        async (tool) => await agent(tool)
      )
      assert.doesNotMatch(JSON.stringify(answers), /Aurora|anna|trattativa/iu)
      const refusals = [await agent('read_thread', { id: outside.id }), await agent('read_attachment', { message: outside.id, attachment })]
      assert.deepEqual(
        refusals.map(({ error }) => error.code),
        ['not_found', 'not_found']
      )
    })
  })

  await t.test('a paused space leaves its manager Accessi alone in the common frame, and its client nothing', async () => {
    const sidebar = studio.getByRole('navigation', { name: 'Navigazione' })
    await studio.goto(`${aurora}/accessi`)
    await button(studio, 'Sospendi spazio').click()
    await studio.getByText(/^Sospendi per entrambe le parti/u).waitFor()
    await button(studio, 'Conferma').click()
    await toast(studio, 'Spazio sospeso.').waitFor()
    await button(studio, 'Riattiva spazio').waitFor()
    const polls = []
    studio.on('request', (request) => {
      const { pathname } = new URL(request.url())
      if (pathname.endsWith('/activity')) {
        polls.push(pathname)
      }
    })
    await Array.fromAsync([here, aurora, `${aurora}/persone`, `${aurora}/posta`], async (address) => {
      await studio.goto(address)
      await studio.waitForURL((url) => url.pathname === `${aurora}/accessi`)
    })
    await visible(studio.getByRole('heading', { name: 'Stato dello spazio · Sospeso', exact: true })).waitFor()
    await visible(sidebar.getByRole('button', { name: /^Cambia spazio/u })).waitFor()
    await visible(sidebar.getByRole('button', { name: 'Menu account' })).waitFor()
    const links = await visible(sidebar.getByRole('link')).evaluateAll((elements) => elements.map(({ pathname }) => pathname))
    assert.deepEqual(links, ['/spazi', `${aurora}/accessi`])
    assert.equal(await visible(sidebar.getByRole('button', { name: /^Cerca|^Nuovo|^Agenti|^Persone/u })).count(), 0)
    assert.equal(await visible(sidebar.getByRole('region')).count(), 0)
    await studio.waitForTimeout(5000)
    assert.deepEqual(polls, [], 'A closed space does not poll')
    await checkLayout(studio, 'space-closed')
    await studio.setViewportSize(DESKTOP)
    await client.goto(here)
    await missing(client).waitFor()

    await studio.getByText('La riattivazione ripristina gli accessi validi.', { exact: true }).waitFor()
    await button(studio, 'Riattiva spazio').click()
    await toast(studio, 'Spazio attivo.').waitFor()
    await button(studio, 'Sospendi spazio').waitFor()
    await visible(sidebar.getByRole('link', { name: /^generale/u })).waitFor()
    await client.goto(here)
    await visible(client.getByText('Anna scrive in Aurora', { exact: true }))
      .first()
      .waitFor()
  })

  await t.test('whoever is removed with a thread open, a scheduled message and a claimed task gets nothing more', async () => {
    process.env.BOARD_URL = app.boardUrl
    const team = board({})
    const { principal } = await team.me()
    const { task } = await team
      .as('giulia')
      .tasks.create(aurora.split('/').at(-1), { text: 'Rileggi la copertina', for: `${principal}+anna` })
    const sent = async () => {
      const schedules = await team.schedules({})
      return schedules.filter(({ text }) => text === 'Promemoria di Anna').length
    }
    await composer(client).fill('Promemoria di Anna')
    await visible(button(client, 'Programma invio')).click()
    await visible(button(client, 'Conferma invio programmato')).click()
    await toast(client, 'Messaggio programmato').waitFor()
    assert.equal(await sent(), 1)
    await client.goto(`${aurora}/apri/${task.id}`)
    const details = visible(client.getByRole('region', { name: 'Dettagli task' }))
    await button(details, 'Prendi in carico').click()
    await details.getByText('In corso', { exact: true }).waitFor()

    await studio.goto(`${aurora}/accessi`)
    const row = studio
      .getByRole('listitem')
      .filter({ has: studio.getByText('Gestisci accesso') })
      .filter({ hasText: 'Anna Rossi' })
    await row.getByText('Gestisci accesso').click()
    await button(row, 'Rimuovi dallo spazio').click()
    await row.getByRole('checkbox', { name: /^Rimuovi @anna/u }).check()
    await button(row, 'Conferma').click()
    await row.waitFor({ state: 'detached' })
    assert.equal(await sent(), 0)
    await studio.goto(`${aurora}/c/generale/task`)
    const card = studio.getByRole('link').filter({ hasText: 'Rileggi la copertina' })
    await visible(card.getByText('Da fare', { exact: true })).waitFor()
    await visible(card.getByText('Chiunque', { exact: true })).waitFor()

    await team.as('giulia').reply(task.id, 'Notizia dopo l’uscita')
    await missing(client).waitFor({ timeout: 90_000 })
    assert.equal(await client.getByText('Notizia dopo l’uscita').count(), 0)
  })
})
