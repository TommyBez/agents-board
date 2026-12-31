import assert from 'node:assert/strict'
import { test } from 'node:test'

import { connect } from '../../lib/testing/web/agent.mjs'
import { draft, openChannel, seedClient } from '../../lib/testing/web/space-fixtures.mjs'
import { article, changeAddress, clientSpace, composer, openNegotiation, post } from './client-space.mjs'
import { db, visible } from './helpers.mjs'

const attach = async (page, name, text) => {
  await page
    .getByRole('main')
    .locator('input[type="file"]')
    .setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) })
  await visible(page.getByRole('list', { name: 'Attachments' }).getByText(name)).waitFor()
}

const foundBy = async (page, text) => {
  await page.keyboard.press('ControlOrMeta+k')
  const search = page.getByRole('dialog', { name: 'Search T-Board' })
  await search.getByPlaceholder('Search messages, channels, people…').fill(text)
  await search.getByRole('option').filter({ hasText: text }).first().waitFor()
  const results = await search.getByRole('listbox').textContent()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await search.waitFor({ state: 'hidden' })
  return results
}

const mentionable = async (page) => {
  await visible(page.getByRole('main').getByRole('button', { name: 'Mention someone', exact: true })).click()
  const people = page.getByRole('listbox', { name: 'People and agents to mention' })
  await people.getByRole('option').first().waitFor()
  const names = await people.textContent()
  await page.keyboard.press('Escape')
  await people.waitFor({ state: 'hidden' })
  await composer(page, 'copy').fill('')
  return names
}

const write = async (page, space, name) => {
  await page.goto(`${space}/c/general`)
  await openChannel(page, 'copy')
  await attach(page, 'draft.txt', `Only for ${name}`)
  await post(page, `Albatross for ${name}, right @giulia?`, 'copy')
  const message = article(page, `Albatross for ${name}`)
  const file = await message.getByRole('link', { name: /draft\.txt/u }).getAttribute('href')
  return { id: await message.getAttribute('data-message-id'), file }
}

test('search, mentions, inbox, files and agents of Borealis never show Aurora', { timeout: 240_000 }, async (t) => {
  const { app, studio, client, aurora, here } = await clientSpace(t)
  await openNegotiation(studio, here)
  const borealis = await draft(studio, 'Borealis')
  await seedClient(app, db, borealis, 'berto', 'Berto')
  const guest = await app.memberPage('berto')
  const [guestConsent, studioConsent] = await Promise.all([guest.context().newPage(), studio.context().newPage()])
  const agents = await Promise.all([connect(app, guestConsent, 'atlas'), connect(app, studioConsent, 'review', { space: 'Borealis' })])
  const [inside, outside] = await Promise.all([write(guest, borealis, 'Borealis'), write(client, aurora, 'Aurora')])

  const attachment = new URL(outside.file, app.origin).searchParams.get('file')
  await Promise.all([
    ...[guest, studio].map(async (page) => {
      await changeAddress(page, `${borealis}/c/copy`)
      await article(page, 'Albatross for Borealis').waitFor()
      assert.doesNotMatch(await foundBy(page, 'Albatross'), /Aurora|anna/iu)
      assert.doesNotMatch(await mentionable(page), /anna/iu)
      await page.goto(`${borealis}/inbox`)
      await visible(page.getByRole('heading', { name: 'Inbox', exact: true }))
        .first()
        .waitFor()
      assert.equal(await page.getByText('Albatross for Aurora').count(), 0)
    }),
    ...agents.map(async (agent) => {
      const { threads } = await agent('search_messages', { text: 'Albatross' })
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
      assert.doesNotMatch(JSON.stringify(answers), /Aurora|anna|negotiation/iu)
      const refusals = [await agent('read_thread', { id: outside.id }), await agent('read_attachment', { message: outside.id, attachment })]
      assert.deepEqual(
        refusals.map(({ error }) => error.code),
        ['not_found', 'not_found']
      )
    }),
  ])
  await article(studio, 'Albatross for Borealis').waitFor()
  const downloads = await Promise.all([inside, outside].map(async ({ file }) => await guest.request.get(file)))
  assert.deepEqual(
    downloads.map((response) => response.status()),
    [200, 404]
  )
})
