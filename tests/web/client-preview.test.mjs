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
  visible(page.getByRole('textbox', { name: `Write in #${channel}…`, description: readers, exact: true }))

test('a manager previews the channels that a client can read', { timeout: 240_000 }, async (t) => {
  const { studio, client, aurora, here } = await clientSpace(t)
  await t.test('the preview hides a private channel and every way of writing, and leaves no unread item read', async () => {
    const sidebar = studio.getByRole('navigation', { name: 'Navigation' })
    const banner = studio.getByRole('complementary', { name: 'Preview' })
    const panel = visible(studio.getByRole('region', { name: 'Conversation' }))
    const unread = visible(sidebar.getByRole('link', { name: /^Inbox.*unread/u }))
    await studio.goto(here)
    await openChannel(studio, 'confidential', { isPrivate: true })
    await post(studio, 'Only for the Team', 'confidential')
    const hidden = await article(studio, 'Only for the Team').getAttribute('data-message-id')
    await post(client, 'Reread the title, @giulia?')
    const asked = visible(client.getByRole('article').filter({ hasText: 'Reread the title' })).first()
    await asked.hover()
    await button(asked, 'Reply').click()
    await visible(client.getByRole('textbox', { name: 'Reply in the conversation…' })).fill('It is in the campaign file')
    await button(visible(client.getByRole('region', { name: 'Conversation' })), 'Send').click()
    await unread.waitFor()

    await studio.goto(`${aurora}/access`)
    await button(studio, 'View as client').click()
    await studio.waitForURL((url) => url.pathname === here)
    await banner.getByText('Client preview · Aurora', { exact: true }).waitFor()
    const message = visible(studio.getByRole('article').filter({ hasText: 'Reread the title' })).first()
    await message.waitFor()
    await visible(sidebar.getByRole('link', { name: 'Projects', exact: true })).waitFor()
    await visible(sidebar.getByRole('link', { name: 'People and agents', exact: true })).waitFor()
    assert.equal(await sidebar.getByRole('link', { name: /confidential$|^Inbox|^My work|^Scheduled|^Access/u }).count(), 0)
    assert.equal(await studio.getByRole('region', { name: 'Welcome' }).count(), 0)
    await message.hover()
    const writing = /^Reply|^Add reaction|^More actions|^New|^Send|^Follow/u
    assert.equal(await visible(studio.getByRole('button', { name: writing })).count(), 0)
    assert.equal(await visible(studio.getByRole('textbox')).count(), 0)
    await checkLayout(studio, 'preview-channel')
    await studio.setViewportSize(DESKTOP)

    await message.getByRole('link', { name: /1 reply/u }).click()
    await studio.waitForURL((url) => url.pathname.startsWith(`${here}/conversation/`))
    await panel.getByText('Reread the title').first().waitFor()
    assert.equal(await visible(studio.getByRole('button', { name: writing })).count(), 0)
    assert.equal(await visible(studio.getByRole('textbox')).count(), 0)
    await Array.fromAsync(['inbox', 'work', 'scheduled', 'c/confidential'], async (page) => {
      await studio.goto(`${aurora}/${page}`)
      await banner.waitFor()
      await visible(studio.getByText(/^This page is not available\.$|^This channel is no longer available\.$/u)).waitFor()
    })
    await studio.goto(`${aurora}/open/${hidden}`)
    await studio.waitForURL((url) => url.pathname === `${aurora}/c/confidential/conversation/${hidden}`)
    await visible(studio.getByText('This channel is no longer available.', { exact: true })).waitFor()
    assert.equal(await studio.getByText('Only for the Team').count(), 0)

    await button(banner, 'Exit').click()
    await studio.waitForURL((url) => url.pathname === `${aurora}/access`)
    await banner.waitFor({ state: 'detached' })
    await unread.waitFor()
    await visible(sidebar.getByRole('link', { name: /confidential$/u })).waitFor()
    await button(studio, 'View as client').waitFor()
  })

  await t.test('at 320 px, with the keyboard alone, the field says who will read in a public and in a private channel', async () => {
    const navigation = client.getByRole('navigation', { name: 'Navigation' })
    await openNegotiation(studio, here)
    await client.setViewportSize({ width: 320, height: 844 })
    await client.goto(here)
    const everyone = announced(client, 'general', 'Read by Team and Aurora')
    await everyone.waitFor()
    await tabTo(client, everyone)
    await tabTo(client, visible(button(client, 'Open navigation')))
    await client.keyboard.press('Enter')
    const place = visible(navigation.getByRole('link', { name: /negotiation$/u }))
    await place.waitFor()
    assert.equal(await navigation.getByRole('link', { name: /confidential$/u }).count(), 0)
    await tabTo(client, place)
    await client.keyboard.press('Enter')
    await client.waitForURL((url) => url.pathname === `${aurora}/c/negotiation`)
    const few = announced(client, 'negotiation', 'Private · Anna, giulia')
    await few.waitFor()
    await checkLayout(client, 'audience-private-client')
    await client.setViewportSize({ width: 320, height: 844 })
    await tabTo(client, few)
    await client.keyboard.type('Only for us two')
    await client.keyboard.press('Enter')
    await article(client, 'Only for us two').waitFor()

    await client.setViewportSize(DESKTOP)
    await visible(button(client, 'Members of #negotiation (2)')).click()
    const people = client.getByRole('dialog', { name: 'Members of #negotiation' })
    await people.getByText('@anna · Aurora · You', { exact: true }).waitFor()
    assert.equal(await people.getByRole('combobox', { name: 'Add person' }).count(), 0)
    await client.goto(`${aurora}/c/confidential`)
    await visible(client.getByText('This channel is no longer available.', { exact: true })).waitFor()
  })
})
