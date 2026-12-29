import assert from 'node:assert/strict'
import { test } from 'node:test'

import { openChannel } from '../../lib/testing/web/space-fixtures.mjs'
import { checkLayout, composeTask, described, threadUrl, visible, workspace } from './helpers.mjs'

const button = (scope, name) => visible(scope.getByRole('button', { name, exact: true })).first()
const article = (scope, text) => visible(scope.getByRole('article').filter({ hasText: text })).first()

test('the audience is announced with the field and follows the chosen channel', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t, ['marta', 'pietro'])
  const page = await app.openInterno('marta')
  await t.test('a reply and a direct message', async () => {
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
  await t.test('a task in a private channel', async () => {
    await page.goto('/spazi/interno/c/generale/task')
    await button(page, 'Nuovo task').click()
    const composer = await composeTask(page, 'Rileggere la guida')
    const field = composer.getByLabel('Cosa c’è da fare?')
    await described(page, field, 'Lo legge tutto il Team')
    await composer.getByRole('combobox', { name: 'Canale' }).click()
    await page.getByRole('option', { name: '#riservato' }).click()
    await described(page, field, 'Privato · marta')
    await field.press('End')
    await field.press('Shift+Enter')
    assert.equal(await field.inputValue(), 'Rileggere la guida\n')
    await field.press('Enter')
    await page.waitForURL(threadUrl('/spazi/interno/c/generale/task'))
    await visible(page.getByRole('region', { name: 'Dettagli task' }).getByText('Da fare', { exact: true })).waitFor()
    assert.deepEqual(app.errors, [])
  })
})
