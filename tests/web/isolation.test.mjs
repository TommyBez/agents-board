import assert from 'node:assert/strict'
import { test } from 'node:test'

import { button, draft } from '../../lib/testing/web/space-fixtures.mjs'
import { article, changeAddress, clientSpace, composer, DESKTOP, missing, post } from './client-space.mjs'
import { checkLayout, openChannelListening, visible } from './helpers.mjs'

const SECRET = 'Confidential pricing of Borealis'
const DRAFT = 'Draft for Aurora'

test('two client spaces stay apart for a person of both and for a client of one', { timeout: 480_000 }, async (t) => {
  const { studio, client, aurora, here } = await clientSpace(t)
  const borealis = await draft(studio, 'Borealis')
  const there = `${borealis}/c/general`

  await t.test('a Borealis conversation does not open under an Aurora address', async () => {
    await studio.goto(there)
    await post(studio, SECRET)
    const message = visible(studio.getByRole('article').filter({ hasText: SECRET })).first()
    await message.hover()
    await button(message, 'Reply').click()
    await studio.waitForURL((url) => url.pathname.startsWith(`${there}/conversation/`))
    const panel = visible(studio.getByRole('region', { name: 'Conversation' }))
    await panel.getByText(SECRET, { exact: true }).waitFor()
    const conversation = new URL(studio.url()).pathname.slice(borealis.length)
    const id = conversation.split('/').at(-1)

    await Promise.all([studio.goto(aurora + conversation), client.goto(aurora + conversation)])
    await panel.getByText('Conversation not available.', { exact: true }).waitFor()
    assert.equal(await studio.getByText(SECRET).count(), 0)
    await visible(client.getByText('Conversation not available.', { exact: true })).waitFor()
    await studio.goto(`${aurora}/open/${id}`)
    await missing(studio).waitFor()
    await Array.fromAsync([borealis + conversation, there, '/spaces/internal/c/general'], async (address) => {
      await client.goto(address)
      await missing(client).waitFor()
      assert.equal(await client.getByText(SECRET).count(), 0)
    })
  })

  await t.test('a client reads and writes on the common screens of their space', async () => {
    await Promise.all([openChannelListening(studio, aurora), client.goto(here)])
    await post(client, 'Anna writes in Aurora')
    await visible(studio.getByText('Anna writes in Aurora', { exact: true }))
      .first()
      .waitFor()
    await checkLayout(client, 'client-channel')
    await client.setViewportSize(DESKTOP)
  })

  await t.test('a draft in #general of Aurora is not in #general of Borealis', async () => {
    await studio.goto(here)
    await composer(studio).fill(DRAFT)
    await changeAddress(studio, there)
    await visible(studio.getByText(SECRET, { exact: true }))
      .first()
      .waitFor()
    assert.equal(await composer(studio).inputValue(), '')
    await changeAddress(studio, here)
    await visible(studio.getByText('Anna writes in Aurora', { exact: true }))
      .first()
      .waitFor()
    assert.equal(await composer(studio).inputValue(), DRAFT)
  })

  await t.test('changing space closes search', async () => {
    await studio.keyboard.press('ControlOrMeta+k')
    const search = studio.getByRole('dialog', { name: 'Search T-Board' })
    await search.getByPlaceholder('Search messages, channels, people…').fill('pricing')
    await search.getByText('No messages found.', { exact: true }).waitFor()
    await changeAddress(studio, there)
    await search.waitFor({ state: 'detached' })
    await studio.keyboard.press('ControlOrMeta+k')
    await search.getByPlaceholder('Search messages, channels, people…').fill('pricing')
    await search.getByRole('option').filter({ hasText: SECRET }).waitFor()
  })

  await t.test('going back to a space shows at once what was written there meanwhile', async () => {
    await openChannelListening(studio, aurora)
    await changeAddress(studio, there)
    await article(studio, SECRET).waitFor()
    await post(client, 'Written while you were in Borealis')
    await studio.goBack()
    await studio.waitForURL((url) => url.pathname === here)
    await article(studio, 'Written while you were in Borealis').waitFor()
  })
})
