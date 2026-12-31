import assert from 'node:assert/strict'
import { test } from 'node:test'

import { openChannel } from '../../lib/testing/web/space-fixtures.mjs'
import { checkLayout, composeTask, described, threadUrl, visible, workspace } from './helpers.mjs'

const button = (scope, name) => visible(scope.getByRole('button', { name, exact: true })).first()
const article = (scope, text) => visible(scope.getByRole('article').filter({ hasText: text })).first()

test('the audience is announced with the field and follows the chosen channel', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t, ['marta', 'pietro'])
  const page = await app.openInternal('marta')
  await t.test('a reply and a direct message', async () => {
    const composer = visible(page.getByRole('textbox', { name: 'Write in #general…' }))
    await described(page, composer, 'Read by the whole Team')
    await composer.fill('Who rereads the guide?')
    await button(page.getByRole('main'), 'Send').click()
    const message = article(page.getByLabel('Messages in #general'), 'Who rereads the guide?')
    await message.hover()
    await button(message, 'Reply').click()
    await page.waitForURL(threadUrl('/spaces/internal/c/general'))
    await described(page, visible(page.getByRole('textbox', { name: 'Reply in the conversation…' })), 'Read by the whole Team')
    await checkLayout(page, 'audience-reply')
    await page.setViewportSize({ width: 1440, height: 940 })

    await openChannel(page, 'confidential', { isPrivate: true })
    await described(page, visible(page.getByRole('textbox', { name: 'Write in #confidential…' })), 'Private · marta')
    await checkLayout(page, 'audience-channel')
    await page.setViewportSize({ width: 1440, height: 940 })

    await visible(page.getByTitle('Write to a person')).first().click()
    await page.getByRole('dialog', { name: 'People' }).getByRole('button', { name: 'Message @pietro in the channel' }).click()
    const direct = page.getByRole('dialog', { name: 'Message in channel' })
    await described(page, direct.getByRole('textbox', { name: 'Write in #confidential…' }), 'Private · marta')
    const privateField = direct.getByRole('textbox', { name: 'Write in #confidential…' })
    const publicField = direct.getByRole('textbox', { name: 'Write in #general…' })
    const choose = async (name) => {
      await direct.getByRole('combobox', { name: 'Channel' }).click()
      await page.getByRole('option', { name }).click()
    }
    await privateField.fill('Only for the private channel')
    const attachment = direct.getByText('private.txt', { exact: true })
    await direct.locator('input[type="file"]').setInputFiles({
      name: 'private.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Confidential'),
    })
    await attachment.waitFor()
    await choose('#general')
    await described(page, publicField, 'Read by the whole Team')
    assert.equal(await publicField.inputValue(), '')
    assert.equal(await attachment.count(), 0)
    await publicField.fill('For everyone')
    await choose('#confidential')
    assert.equal(await privateField.inputValue(), 'Only for the private channel')
    await attachment.waitFor()
    await choose('#general')
    assert.equal(await publicField.inputValue(), 'For everyone')
    assert.deepEqual(app.errors, [])
  })
  await t.test('a task in a private channel', async () => {
    await page.goto('/spaces/internal/c/general/task')
    await button(page, 'New task').click()
    const composer = await composeTask(page, 'Reread the guide')
    const field = composer.getByLabel('What needs to be done?')
    await described(page, field, 'Read by the whole Team')
    await composer.getByRole('combobox', { name: 'Channel' }).click()
    await page.getByRole('option', { name: '#confidential' }).click()
    await described(page, field, 'Private · marta')
    await field.press('End')
    await field.press('Shift+Enter')
    assert.equal(await field.inputValue(), 'Reread the guide\n')
    await field.press('Enter')
    await page.waitForURL(threadUrl('/spaces/internal/c/general/task'))
    await visible(page.getByRole('region', { name: 'Task details' }).getByText('To do', { exact: true })).waitFor()
    assert.deepEqual(app.errors, [])
  })
})
