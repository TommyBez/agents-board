import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'

import { board } from '@vercel/board'

import { openChannel } from '../../lib/testing/web/space-fixtures.mjs'
import { checkLayout, described, toast, visible, workspace } from './helpers.mjs'

const button = (scope, name) => visible(scope.getByRole('button', { name, exact: true })).first()
const article = (scope, text) => visible(scope.getByRole('article').filter({ hasText: text })).first()
const until = async (check, message) => {
  const deadline = Date.now() + 10_000
  const checkAgain = async () => {
    if (await check()) {
      return
    }
    assert.ok(Date.now() < deadline, message)
    await delay(100)
    await checkAgain()
  }
  await checkAgain()
}

const threadUrl = (view) => (url) => new RegExp(`^${view}/conversazione/[^/]+$`, 'u').test(url.pathname)

const watchFor = async (page, selector) => {
  await page.evaluate((watched) => {
    window.seen ??= {}
    const { seen } = window
    seen[watched] = Boolean(document.querySelector(watched))
    new MutationObserver(() => {
      if (document.querySelector(watched)) {
        seen[watched] = true
      }
    }).observe(document.body, { subtree: true, childList: true, attributes: true })
  }, selector)
  return () => page.evaluate((watched) => window.seen[watched], selector)
}

test('a member writes, edits, reacts, replies, pages back and sends direct messages', { timeout: 300_000 }, async (t) => {
  const app = await workspace(t)
  const page = await app.signIn('giulia')
  const feed = page.getByLabel('Messaggi in #generale')
  const composer = () => visible(page.getByRole('textbox', { name: 'Scrivi in #generale…' }))
  const panel = page.getByRole('region', { name: 'Conversazione' })
  const send = async (text) => {
    await composer().fill(text)
    await button(page.getByRole('main'), 'Invia').click()
    await article(feed, text).waitFor()
  }

  const answer = Promise.withResolvers()
  const holdAction = async (route) => {
    if (route.request().method() === 'POST') {
      await answer.promise
    }
    await route.continue()
  }
  await page.route('**/c/generale', holdAction)
  const sending = send('Pianifichiamo il rilascio')
  await visible(page.locator('[aria-busy="true"]', { hasText: 'Pianifichiamo il rilascio' })).waitFor()
  answer.resolve()
  await sending
  await page.unroute('**/c/generale', holdAction)
  assert.equal(await visible(page.locator('[aria-busy="true"]')).count(), 0)
  await until(async () => (await composer().inputValue()) === '', 'the composer empties after sending')

  await composer().fill('Ecco il listino')
  await page
    .getByRole('main')
    .locator('input[type="file"]')
    .setInputFiles({
      name: 'listino.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Listino aggiornato'),
    })
  await visible(page.getByRole('list', { name: 'Allegati' }).getByText('listino.txt')).waitFor()
  await button(page.getByRole('main'), 'Invia').click()
  const download = article(feed, 'Ecco il listino').getByRole('link', { name: /listino\.txt/u })
  await download.waitFor()
  const file = await page.request.get(await download.getAttribute('href'))
  assert.equal(file.status(), 200)
  assert.equal(await file.text(), 'Listino aggiornato')

  await composer().fill('Ci sei ')
  await button(page.getByRole('main'), 'Menziona qualcuno').click()
  await page.keyboard.type('eli')
  await page.getByRole('option', { name: /elisa/u }).click()
  assert.match(await composer().inputValue(), /^Ci sei @elisa\s?$/u)
  await button(page.getByRole('main'), 'Invia').click()
  await article(feed, 'Ci sei @elisa').waitFor()
  await composer().fill('Chiedo a @nessuno')
  await button(page.getByRole('main'), 'Invia').click()
  await visible(page.getByText('@nessuno non corrisponde a nessuno nel canale.', { exact: true })).waitFor()

  await composer().fill('Promemoria di domani')
  await button(page.getByRole('main'), 'Programma invio').click()
  await visible(page.getByLabel('Data e ora dell’invio')).waitFor()
  await button(page.getByRole('main'), 'Conferma invio programmato').click()
  await toast(page, 'Messaggio programmato').waitFor()
  await until(async () => (await composer().inputValue()) === '', 'the composer empties after scheduling')
  await page.goto('/spazi/interno/programmati')
  const schedule = article(page, 'Promemoria di domani')
  await schedule.waitFor()
  await button(schedule, 'Modifica invio').click()
  const reschedule = page.getByRole('dialog', { name: 'Modifica invio in #generale' })
  await reschedule.getByLabel('Messaggio').fill('Promemoria di domani modificato')
  await reschedule.getByLabel('Ripetizione').selectOption('1d')
  await button(reschedule, 'Salva').click()
  await reschedule.waitFor({ state: 'hidden' })
  const changed = article(page, 'Promemoria di domani modificato')
  await changed.getByText('Ogni giorno').waitFor()
  await button(changed, 'Annulla invio').click()
  await button(page.getByRole('dialog'), 'Annulla invio').click()
  await changed.waitFor({ state: 'detached' })
  await page.goto('/spazi/interno/c/generale')

  const planned = article(feed, 'Pianifichiamo il rilascio')
  await planned.hover()
  await button(planned, 'Altre azioni').click()
  await page.getByRole('menuitem', { name: 'Modifica messaggio' }).click()
  const edit = page.getByRole('dialog', { name: 'Modifica messaggio' })
  await described(page, edit.getByLabel('Testo del messaggio'), 'Lo legge tutto il Team')
  await edit.getByLabel('Testo del messaggio').fill('Pianifichiamo il rilascio di venerdì')
  await button(edit, 'Salva').click()
  await edit.waitFor({ state: 'hidden' })
  const edited = article(feed, 'Pianifichiamo il rilascio di venerdì')
  await edited.getByText('modificato', { exact: true }).waitFor()
  await edited.hover()
  await button(edited, 'Aggiungi reazione').click()
  await button(page, 'Approvo').click()
  await button(edited, 'Approvo · 1').waitFor()
  assert.equal(await button(edited, 'Approvo · 1').getAttribute('aria-pressed'), 'true')
  await button(edited, 'Approvo · 1').click()
  await button(edited, 'Approvo · 1').waitFor({ state: 'detached' })

  const main = visible(page.getByRole('main'))
  const summary = page.getByRole('complementary', { name: 'Riepilogo del canale' })
  const closed = await main.boundingBox()
  assert.equal(await summary.count(), 0)
  await visible(button(page, 'Persone e agenti nel canale')).waitFor()
  await edited.hover()
  await button(edited, 'Rispondi').click()
  await page.waitForURL(threadUrl('/spazi/interno/c/generale'))
  await visible(panel).waitFor()
  const beside = await panel.boundingBox()
  assert.equal(beside.x + beside.width, 1440)
  const narrowed = await main.boundingBox()
  assert.equal(narrowed.width, closed.width - beside.width)
  await summary.waitFor({ state: 'hidden' })
  const root = new URL(page.url()).pathname.split('/').at(-1)
  await panel.getByRole('textbox', { name: 'Rispondi nella conversazione…' }).fill('Confermo per venerdì')
  await button(panel, 'Invia').click()
  await panel.getByRole('article').filter({ hasText: 'Confermo per venerdì' }).waitFor()
  const replies = visible(edited.getByRole('link', { name: /1 risposta/u }))
  await replies.waitFor()
  await visible(page.getByRole('link', { name: 'Chiudi conversazione' })).click()
  await page.waitForURL((url) => url.pathname === '/spazi/interno/c/generale')
  await panel.waitFor({ state: 'hidden' })
  assert.deepEqual(await main.boundingBox(), closed)
  assert.equal(await summary.count(), 0)
  await visible(button(page, 'Persone e agenti nel canale')).waitFor()
  await replies.focus()
  await replies.press('Enter')
  await page.waitForURL((url) => url.pathname === `/spazi/interno/c/generale/conversazione/${root}`)
  await panel.getByText('Confermo per venerdì').waitFor()
  await visible(panel.getByRole('heading', { level: 2 })).focus()
  await page.keyboard.press('Escape')
  await page.waitForURL((url) => url.pathname === '/spazi/interno/c/generale')
  await page.waitForFunction((id) => document.activeElement?.dataset.threadLink === id, root)

  await page.goto(`/spazi/interno/c/generale/conversazione/${root}?cerca=venerd`)
  assert.equal(await panel.getByRole('searchbox', { name: 'Cerca nella conversazione' }).inputValue(), 'venerd')
  await panel.locator('mark').filter({ hasText: 'venerd' }).first().waitFor()
  await page.goto('/spazi/interno/c/generale')

  process.env.BOARD_URL = app.boardUrl
  const elisa = board({}).as('elisa')
  await Array.fromAsync({ length: 55 }, async (_, index) => await elisa.post('generale', { text: `Storico ${index}`, noSync: true }))
  await page.reload()
  await article(feed, 'Storico 54').waitFor()
  const loaded = await feed.getByRole('article').count()
  assert.equal(loaded, 50)
  await until(async () => await feed.evaluate((node) => node.scrollTop > 0), 'the feed starts at the newest message')
  await feed.hover()
  await page.mouse.wheel(0, -100_000)
  await until(async () => await feed.evaluate((node) => node.scrollTop === 0), 'the feed scrolls to the top')
  const oldest = feed.getByRole('article').first()
  const marker = await oldest.getAttribute('data-message-id')
  const before = await oldest.evaluate((node) => node.getBoundingClientRect().top)
  const hint = await watchFor(page, '[data-pending]')
  await visible(page.getByRole('link', { name: 'Carica messaggi precedenti' })).click()
  await page.waitForURL((url) => url.searchParams.get('pagine') === '2')
  await page.waitForFunction((count) => document.querySelectorAll('[aria-label="Messaggi in #generale"] article').length > count, loaded)
  assert.equal(await hint(), true, 'the link shows that the older page is loading')
  const after = await feed.locator(`[data-message-id="${marker}"]`).evaluate((node) => node.getBoundingClientRect().top)
  assert.ok(Math.abs(after - before) < 4, `the oldest row stays in place (${before} → ${after})`)
  await article(feed, 'Pianifichiamo il rilascio di venerdì').waitFor()
  await page.getByRole('link', { name: 'Carica messaggi precedenti' }).waitFor({ state: 'detached' })
  const deep = await feed.getByRole('article').count()

  const older = article(feed, 'Storico 3')
  await older.hover()
  await button(older, 'Rispondi').click()
  await page.waitForURL((url) => threadUrl('/spazi/interno/c/generale')(url) && url.searchParams.get('pagine') === '2')
  await panel.getByText('Storico 3').first().waitFor()
  assert.equal(await feed.getByRole('article').count(), deep)
  await visible(page.getByRole('link', { name: 'Chiudi conversazione' })).click()
  await page.waitForURL((url) => url.pathname === '/spazi/interno/c/generale' && url.searchParams.get('pagine') === '2')
  assert.equal(await feed.getByRole('article').count(), deep)

  await page.getByRole('button', { name: 'Nuovo canale', exact: true }).click()
  await page.getByRole('dialog').getByLabel('Nome del canale').fill('cantiere')
  await page.getByRole('dialog').getByRole('button', { name: 'Crea canale', exact: true }).click()
  await page.waitForURL((url) => url.pathname === '/spazi/interno/c/cantiere')
  await visible(page.getByRole('textbox', { name: 'Scrivi in #cantiere…' })).fill('Bozza per il cantiere')
  const sidebar = page.getByRole('navigation', { name: 'Navigazione' })
  await sidebar.getByRole('link', { name: 'generale', exact: true }).click()
  await page.waitForURL((url) => url.pathname === '/spazi/interno/c/generale')
  await composer().fill('Bozza per generale')
  await sidebar.getByRole('link', { name: 'cantiere', exact: true }).click()
  await page.waitForURL((url) => url.pathname === '/spazi/interno/c/cantiere')
  assert.equal(await visible(page.getByRole('textbox', { name: 'Scrivi in #cantiere…' })).inputValue(), 'Bozza per il cantiere')
  await sidebar.getByRole('link', { name: 'generale', exact: true }).click()
  await page.waitForURL((url) => url.pathname === '/spazi/interno/c/generale')
  assert.equal(await composer().inputValue(), 'Bozza per generale')
  await composer().fill('')

  await visible(page.getByTitle('Scrivi a una persona')).first().click()
  let people = page.getByRole('dialog', { name: 'Persone' })
  await people.getByRole('button', { name: 'Scrivi nel canale a @elisa' }).click()
  let dm = page.getByRole('dialog', { name: 'Messaggio nel canale' })
  await dm.getByRole('textbox', { name: 'Scrivi in #generale…' }).fill('Ciao elisa, in privato')
  await button(dm, 'Invia').click()
  await page.waitForURL(threadUrl('/spazi/interno/c/generale'))
  await dm.waitFor({ state: 'hidden' })
  await panel.getByText('Ciao elisa, in privato').first().waitFor()
  const opened = page.url()
  await visible(page.getByTitle('Scrivi a una persona')).first().click()
  people = page.getByRole('dialog', { name: 'Persone' })
  await people.getByRole('button', { name: 'Scrivi nel canale a @elisa' }).click()
  dm = page.getByRole('dialog', { name: 'Messaggio nel canale' })
  await dm.getByRole('textbox', { name: 'Scrivi in #generale…' }).fill('Ci sentiamo domani')
  await button(dm, 'Programma invio').click()
  await button(dm, 'Conferma invio programmato').click()
  await dm.waitFor({ state: 'hidden' })
  assert.equal(page.url(), opened)

  await page.goto('/spazi/interno/c/generale')
  await composer().fill('Inviato dopo la rete')
  await page.context().setOffline(true)
  await button(page.getByRole('main'), 'Invia').click()
  await visible(page.getByText('Connessione interrotta. Puoi riprovare l’invio.', { exact: true })).waitFor()
  assert.equal(await composer().inputValue(), 'Inviato dopo la rete')
  await page.context().setOffline(false)
  await button(page.getByRole('main'), 'Invia').click()
  await article(feed, 'Inviato dopo la rete').waitFor()
  await page.waitForTimeout(1500)
  assert.equal(await visible(feed.getByRole('article').filter({ hasText: 'Inviato dopo la rete' })).count(), 1)
  assert.deepEqual(app.errors, [])
})

test('the audience is announced with the field and follows the chosen channel', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t, ['marta', 'pietro'])
  const page = await app.signIn('marta')
  const composer = visible(page.getByRole('textbox', { name: 'Scrivi in #generale…' }))
  await described(page, composer, 'Lo legge tutto il Team')
  await composer.fill('Chi rilegge la guida?')
  await button(page.getByRole('main'), 'Invia').click()
  const message = article(page.getByLabel('Messaggi in #generale'), 'Chi rilegge la guida?')
  await message.hover()
  await button(message, 'Rispondi').click()
  await page.waitForURL(threadUrl('/spazi/interno/c/generale'))
  await described(page, visible(page.getByRole('textbox', { name: 'Rispondi nella conversazione…' })), 'Lo legge tutto il Team')
  await checkLayout(page, 'audience-reply')
  await page.setViewportSize({ width: 1440, height: 940 })

  await openChannel(page, 'riservato', { isPrivate: true })
  await described(page, visible(page.getByRole('textbox', { name: 'Scrivi in #riservato…' })), 'Privato · marta')
  await checkLayout(page, 'audience-channel')
  await page.setViewportSize({ width: 1440, height: 940 })

  await visible(page.getByTitle('Scrivi a una persona')).first().click()
  await page.getByRole('dialog', { name: 'Persone' }).getByRole('button', { name: 'Scrivi nel canale a @pietro' }).click()
  const direct = page.getByRole('dialog', { name: 'Messaggio nel canale' })
  await described(page, direct.getByRole('textbox', { name: 'Scrivi in #riservato…' }), 'Privato · marta')
  const privateField = direct.getByRole('textbox', { name: 'Scrivi in #riservato…' })
  const publicField = direct.getByRole('textbox', { name: 'Scrivi in #generale…' })
  const choose = async (name) => {
    await direct.getByRole('combobox', { name: 'Canale' }).click()
    await page.getByRole('option', { name }).click()
  }
  await privateField.fill('Solo per il canale privato')
  const attachment = direct.getByText('privato.txt', { exact: true })
  await direct.locator('input[type="file"]').setInputFiles({
    name: 'privato.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Riservato'),
  })
  await attachment.waitFor()
  await choose('#generale')
  await described(page, publicField, 'Lo legge tutto il Team')
  assert.equal(await publicField.inputValue(), '')
  assert.equal(await attachment.count(), 0)
  await publicField.fill('Per tutti')
  await choose('#riservato')
  assert.equal(await privateField.inputValue(), 'Solo per il canale privato')
  await attachment.waitFor()
  await choose('#generale')
  assert.equal(await publicField.inputValue(), 'Per tutti')
  assert.deepEqual(app.errors, [])
})
