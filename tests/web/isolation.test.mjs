import assert from 'node:assert/strict'
import { test } from 'node:test'

import { button, draft } from '../../lib/testing/web/space-fixtures.mjs'
import { article, changeAddress, clientSpace, composer, DESKTOP, missing, post } from './client-space.mjs'
import { checkLayout, visible } from './helpers.mjs'

const SECRET = 'Listino riservato di Boreale'
const DRAFT = 'Bozza per Aurora'

test('two client spaces stay apart for a person of both and for a client of one', { timeout: 480_000 }, async (t) => {
  const { studio, client, aurora, here } = await clientSpace(t)
  const boreale = await draft(studio, 'Boreale')
  const there = `${boreale}/c/generale`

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
})
