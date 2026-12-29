import assert from 'node:assert/strict'
import { test } from 'node:test'

import { board } from '@vercel/board'

import { boardPrincipal, profileActor } from '../../lib/board/connection.ts'
import { toExactMentions } from '../../lib/board/mention-text.ts'
import { visible, workspace } from './helpers.mjs'

const button = (scope, name) => visible(scope.getByRole('button', { name, exact: true })).first()

const MENTION = 'Ci sono novità per @giulia'

test('a thread stays unread when it is marked while open and is read when it opens again', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t)
  const [page, elisa] = await Promise.all([app.openInterno('giulia'), app.openInterno('elisa')])
  const main = visible(page.getByRole('main'))
  const row = main.getByRole('article').filter({ hasText: 'Ci sono novità per' })
  const markRead = row.getByRole('button', { name: 'Segna come letto', exact: true })
  const markUnread = row.getByRole('button', { name: 'Segna come da leggere', exact: true })
  const panel = visible(page.getByRole('region', { name: 'Conversazione' }))
  const folders = page.getByRole('navigation', { name: 'Filtra posta' })
  const inbox = visible(page.getByRole('navigation', { name: 'Navigazione' }).getByRole('link', { name: /^Posta/u })).first()
  const staysUnread = async (step) => {
    await page.clock.runFor(1000)
    await inbox.filter({ hasText: /1\s*non letti/u }).waitFor()
    assert.equal(await markRead.count(), 1, `${step}: the thread was marked read again`)
  }
  const isRead = async () => {
    await inbox.filter({ hasNotText: /non letti/u }).waitFor()
    await markUnread.and(page.locator(':enabled')).waitFor()
  }
  const open = async () => {
    await row.getByRole('link').click()
  }
  const loaded = async () => {
    await visible(panel.getByText('Ci sono novità per')).first().waitFor()
  }
  const close = async () => {
    await panel.getByRole('link', { name: /^Chiudi/u }).click()
    await page.waitForURL((url) => url.pathname === '/spazi/interno/posta')
  }

  await visible(elisa.getByRole('textbox', { name: 'Scrivi in #generale…' })).fill(MENTION)
  await button(elisa, 'Invia').click()
  await inbox.filter({ hasText: /1\s*non letti/u }).waitFor()
  await page.clock.install()
  await page.goto('/spazi/interno/posta')
  await markRead.click()
  await isRead()

  await t.test('marked before the thread has loaded', async () => {
    await open()
    await markUnread.click()
    await loaded()
    await staysUnread('opening')
  })

  await t.test('switched to another folder', async () => {
    await visible(folders.getByRole('link', { name: /^Da leggere/u })).click()
    await page.waitForURL((url) => url.pathname.startsWith('/spazi/interno/posta/da-leggere/conversazione/'))
    await loaded()
    await staysUnread('switching folder')
    await visible(folders.getByRole('link', { name: 'Tutti', exact: true })).click()
    await page.waitForURL((url) => url.pathname.startsWith('/spazi/interno/posta/conversazione/'))
  })

  await t.test('opened again', async () => {
    await close()
    await open()
    await isRead()
    await close()
    await markUnread.click()
    await staysUnread('closed')
    await open()
    await isRead()
  })

  await t.test('opened from the page of all the spaces', async () => {
    await visible(elisa.getByRole('textbox', { name: 'Scrivi in #generale…' })).fill('Un’altra notizia per @giulia')
    await button(elisa, 'Invia').click()
    await inbox.filter({ hasText: /1\s*non letti/u }).waitFor()
    await page.goto('/spazi')
    const unread = page.getByRole('region', { name: 'Da leggere' })
    await unread.getByRole('link', { name: /Un’altra notizia per/u }).click()
    await page.waitForURL((url) => url.pathname.startsWith('/spazi/interno/posta/conversazione/'))
    await visible(panel.getByText('Un’altra notizia per')).first().waitFor()
    await inbox.filter({ hasNotText: /non letti/u }).waitFor()
    await page.goto('/spazi')
    await unread.waitFor({ state: 'detached' })
  })
  await t.test('the spaces overview expands and collapses unread messages after the first twenty', async () => {
    process.env.BOARD_URL = app.boardUrl
    const team = board({})
    const principal = await boardPrincipal(team)
    const author = team.as('elisa')
    const updates = Array.from({ length: 20 }, (_, index) => `Aggiornamento ${index + 1} per`)
    await Promise.all(
      updates.map(async (message) => {
        const text = toExactMentions(`${message} @giulia`, (handle) => profileActor(principal, handle))
        return await author.post('generale', { text, noSync: true })
      })
    )
    const last = 'Aggiornamento 21 per'
    await visible(elisa.getByRole('textbox', { name: 'Scrivi in #generale…' })).fill(`${last} @giulia`)
    await button(elisa, 'Invia').click()
    await Promise.all(
      [...updates, last].map(async (text) => {
        await visible(elisa.getByRole('article').filter({ hasText: text }))
          .first()
          .waitFor()
      })
    )
    await page.goto('/spazi')
    const unread = page.getByRole('region', { name: 'Da leggere' })
    const rows = unread.getByRole('listitem')
    await unread.getByText('Mostra un altro').waitFor()
    assert.equal(await rows.count(), 20)
    await unread.getByText('Mostra un altro').click()
    assert.equal(await rows.count(), 21)
    await unread.getByText('Mostra meno').click()
    assert.equal(await rows.count(), 20)
  })
  assert.deepEqual(app.errors, [])
})
