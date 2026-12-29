import assert from 'node:assert/strict'
import { test } from 'node:test'

import { button, openChannel } from '../../lib/testing/web/space-fixtures.mjs'
import { article, clientSpace, DESKTOP, openNegotiation, post } from './client-space.mjs'
import { checkLayout, visible } from './helpers.mjs'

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

test('a manager previews the channels that a client can read', { timeout: 240_000 }, async (t) => {
  const { studio, client, aurora, here } = await clientSpace(t)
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
    await openNegotiation(studio, here)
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
})
