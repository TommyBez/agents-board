import assert from 'node:assert/strict'
import { test } from 'node:test'

import { connect } from '../../lib/testing/web/agent.mjs'
import { accept, draft, openChannel, send } from '../../lib/testing/web/space-fixtures.mjs'
import { article, changeAddress, clientSpace, composer, openNegotiation, post } from './client-space.mjs'
import { db, visible } from './helpers.mjs'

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

const write = async (page, space, name) => {
  await page.goto(`${space}/c/generale`)
  await openChannel(page, 'testi')
  await attach(page, 'bozza.txt', `Solo per ${name}`)
  await post(page, `Albatros per ${name}, vero @giulia?`, 'testi')
  const message = article(page, `Albatros per ${name}`)
  const file = await message.getByRole('link', { name: /bozza\.txt/u }).getAttribute('href')
  return { id: await message.getAttribute('data-message-id'), file }
}

test('search, mentions, inbox, files and agents of Boreale never show Aurora', { timeout: 240_000 }, async (t) => {
  const { app, studio, client, aurora, here } = await clientSpace(t)
  await openNegotiation(studio, here)
  const boreale = await draft(studio, 'Boreale')
  const guest = await accept(app, db, await send(app, studio, 'Boreale', 'berto@example.test'), 'berto', 'Berto', boreale)
  const [guestConsent, studioConsent] = await Promise.all([guest.context().newPage(), studio.context().newPage()])
  const agents = await Promise.all([connect(app, guestConsent, 'atlante'), connect(app, studioConsent, 'revisione', { space: 'Boreale' })])
  const [inside, outside] = await Promise.all([write(guest, boreale, 'Boreale'), write(client, aurora, 'Aurora')])

  await Promise.all(
    [guest, studio].map(async (page) => {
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
  )
  await article(studio, 'Albatros per Boreale').waitFor()
  const downloads = await Promise.all([inside, outside].map(async ({ file }) => await guest.request.get(file)))
  assert.deepEqual(
    downloads.map((response) => response.status()),
    [200, 404]
  )

  const attachment = new URL(outside.file, app.origin).searchParams.get('file')
  await Promise.all(
    agents.map(async (agent) => {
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
  )
})
