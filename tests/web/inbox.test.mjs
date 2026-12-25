import assert from 'node:assert/strict'
import { test } from 'node:test'

import { article, button, choose, follow, link, visible } from '../../lib/testing/web/page.mjs'
import { conversation, sidebar, toast, workspace, write } from './helpers.mjs'

const openInbox = async (t) => {
  const app = await workspace(t)
  const page = await app.signIn('giulia')
  const elisa = await app.signIn('elisa')
  const reads = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.headers()['next-action'] && /"action":"read"/u.test(request.postData() ?? '')) {
      reads.push(request.url())
    }
  })
  const inbox = sidebar(page).getByRole('link', { name: /^In arrivo/u })
  const unread = inbox.filter({ hasText: /1\s*non letti/u })
  const row = article(page.getByRole('main'), 'Ci sono novità per')
  const sent = await write(elisa, 'Ci sono novità per @giulia')
  await unread.waitFor({ timeout: 30_000 })
  return {
    page,
    reads,
    inbox,
    unread,
    noneUnread: inbox.filter({ hasNotText: /non letti/u }),
    row,
    markRead: button(row, 'Segna come letto'),
    markUnread: button(row, 'Segna come da leggere'),
    folder: (name) => link(page.getByRole('navigation', { name: 'Filtra posta' }), name),
    opened: visible(conversation(page).getByText('Ci sono novità per')).first(),
    id: await sent.getAttribute('data-message-id'),
  }
}

test('the inbox counts mentions, marks a thread read once and keeps the thread across folders', { timeout: 240_000 }, async (t) => {
  const { page, reads, inbox, unread, noneUnread, row, markRead, markUnread, folder, opened, id } = await openInbox(t)

  await follow(inbox, '/posta')
  await follow(folder('Da leggere'), '/posta/da-leggere')
  await markRead.waitFor()
  await follow(row.getByRole('link'), `/posta/da-leggere/conversazione/${id}?da-leggere=${id}`)
  await opened.waitFor()
  await noneUnread.waitFor()
  await row.waitFor({ state: 'detached' })
  await opened.waitFor()
  await page.waitForTimeout(2000)
  assert.equal(reads.length, 1, 'Opening an unread thread marks it read once')

  await follow(folder('Tutti'), `/posta/conversazione/${id}`)
  await opened.waitFor()
  await markUnread.click()
  await markRead.waitFor()
  await unread.waitFor()
  await page.waitForTimeout(2000)
  await page.goto('/posta')
  await markRead.waitFor()
  assert.equal(reads.length, 1, 'Marking the open thread unread sticks')
  await markRead.click()
  await markUnread.waitFor()

  await page.goto('/posta')
  await choose(button(row, 'Posticipa'), 'Domani alle 9', 'menuitem')
  await toast(page, 'Conversazione posticipata').waitFor()
  await row.waitFor({ state: 'detached' })
  await follow(folder('Posticipati'), '/posta/posticipate')
  await button(row, 'Riporta in posta').waitFor()
  await markUnread.click()
  await markRead.waitFor()
  await button(row, 'Rimuovi dalla posta').click()
  await toast(page, 'Rimosso dalla posta').waitFor()
  await row.waitFor({ state: 'detached' })
  await page.reload()
  await folder('Posticipati').waitFor()
  assert.equal(await row.count(), 0)

  await page.goto(`/posta/conversazione/${id}`)
  await opened.waitFor()
  await follow(folder('Da leggere'), `/posta/da-leggere/conversazione/${id}`)
  await opened.waitFor()
  await follow(folder('Posticipati'), `/posta/posticipate/conversazione/${id}`)
  await opened.waitFor()
  assert.equal(await folder('Posticipati').getAttribute('aria-current'), 'page')

  const followThread = button(conversation(page), 'Segui conversazione')
  const unfollowThread = button(conversation(page), 'Smetti di seguire la conversazione')
  await unfollowThread.click()
  await followThread.waitFor()
  await page.reload()
  await followThread.click()
  await unfollowThread.waitFor()
})

test('a thread stays unread when it is marked while open and is read when it opens again', { timeout: 240_000 }, async (t) => {
  const { page, unread, noneUnread, row, markRead, markUnread, folder, opened } = await openInbox(t)
  const thread = row.getByRole('link')
  const staysUnread = async () => {
    await page.waitForTimeout(1000)
    await unread.waitFor()
    assert.equal(await markRead.count(), 1, 'the thread was marked read again')
  }
  const isRead = async () => {
    await noneUnread.waitFor()
    await markUnread.and(page.locator(':enabled')).waitFor()
  }
  const close = async () => {
    await follow(conversation(page).getByRole('link', { name: /^Chiudi/u }), '/posta')
  }
  await page.goto('/posta')
  await markRead.click()
  await isRead()

  await t.test('marked before the thread has loaded', async () => {
    await thread.click()
    await markUnread.click()
    await opened.waitFor()
    await staysUnread()
  })

  await t.test('switched to another folder', async () => {
    await follow(folder('Da leggere'), '/posta/da-leggere/conversazione/*')
    await opened.waitFor()
    await staysUnread()
    await follow(folder('Tutti'), '/posta/conversazione/*')
  })

  await t.test('opened again', async () => {
    await close()
    await thread.click()
    await isRead()
    await close()
    await markUnread.click()
    await staysUnread()
    await thread.click()
    await isRead()
  })
})
