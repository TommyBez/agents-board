import assert from 'node:assert/strict'
import { test } from 'node:test'

import { instant } from '@next/playwright'

import { visible, workspace } from './helpers.mjs'

test(
  'a member signs in, writes, moves between client spaces and the workspace, and archives a channel',
  { timeout: 240_000 },
  async (t) => {
    const app = await workspace(t, ['giulia'])
    const page = await app.signIn('giulia')
    const sidebar = page.getByRole('navigation', { name: 'Navigazione' })
    const channelLink = (name) => sidebar.getByRole('link', { name, exact: true })
    const heading = (name) => visible(page.getByRole('heading', { name, exact: true, level: 1 })).first()

    await instant(page, async () => {
      await page.reload()
      await sidebar.waitFor()
    })

    await visible(page.getByRole('textbox', { name: 'Scrivi in #generale…' })).fill('Prima prova del giorno')
    await visible(page.getByRole('button', { name: 'Invia', exact: true })).click()
    await visible(page.getByRole('article').filter({ hasText: 'Prima prova del giorno' })).waitFor()

    const returnFromSpaces = async () => {
      await page.waitForURL((url) => url.pathname === '/spazi')
      await visible(page.getByRole('main').getByRole('link', { name: /^Interno/u })).click()
      await page.waitForURL((url) => url.pathname === '/spazi/interno/c/generale')
      await heading('generale').waitFor()
      await visible(page.getByRole('article').filter({ hasText: 'Prima prova del giorno' })).waitFor()
      assert.deepEqual(app.errors, [])
    }
    await sidebar.getByRole('button', { name: /^Cambia spazio Interno/u }).click()
    await page.getByRole('link', { name: 'Tutti gli spazi', exact: true }).click()
    await returnFromSpaces()
    await page.goto('/spazi')
    await returnFromSpaces()

    await page.getByRole('button', { name: 'Nuovo canale', exact: true }).click()
    await page.getByRole('dialog').getByLabel('Nome del canale').fill('lancio-app')
    await page.getByRole('dialog').getByRole('button', { name: 'Crea canale', exact: true }).click()
    await page.waitForURL((url) => url.pathname === '/spazi/interno/c/lancio-app')
    await heading('lancio-app').waitFor()
    await channelLink('lancio-app').waitFor()

    await visible(page.getByRole('button', { name: 'Archivia #lancio-app', exact: true })).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Archivia canale', exact: true }).click()
    await page.waitForURL((url) => url.pathname === '/spazi/interno/c/generale' && url.search === '')
    await heading('generale').waitFor()
    await channelLink('generale').waitFor()
    assert.equal(await channelLink('lancio-app').count(), 0)
    assert.deepEqual(app.errors, [])
  }
)
