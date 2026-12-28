import assert from 'node:assert/strict'
import { test } from 'node:test'

import { toast, visible, workspace } from './helpers.mjs'

const button = (scope, name) => visible(scope.getByRole('button', { name, exact: true })).first()

const MENTION = 'Ci sono novità per @giulia'

test('the inbox counts mentions, marks a thread read once and keeps the thread across folders', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t)
  const page = await app.signIn('giulia')
  const elisa = await app.signIn('elisa')
  const sidebar = page.getByRole('navigation', { name: 'Navigazione' })
  const inbox = visible(sidebar.getByRole('link', { name: /^In arrivo/u })).first()
  const list = visible(page.getByRole('main'))
  const row = list.getByRole('article').filter({ hasText: 'Ci sono novità per' })
  const panel = page.getByRole('region', { name: 'Conversazione' })
  const folders = page.getByRole('navigation', { name: 'Filtra posta' })
  const folder = (name) => visible(folders.getByRole('link', { name, exact: true }))
  const reads = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.headers()['next-action'] && /"action":"read"/u.test(request.postData() ?? '')) {
      reads.push(request.url())
    }
  })

  await visible(elisa.getByRole('textbox', { name: 'Scrivi in #generale…' })).fill(MENTION)
  await button(elisa, 'Invia').click()
  const sent = visible(elisa.getByRole('article').filter({ hasText: 'Ci sono novità per' })).first()
  await sent.waitFor()
  const id = await sent.getAttribute('data-message-id')
  assert.ok(id)

  await inbox.filter({ hasText: /1\s*non letti/u }).waitFor({ timeout: 30_000 })

  await inbox.click()
  await page.waitForURL((url) => url.pathname === '/spazi/interno/posta')
  await folder('Da leggere').click()
  await page.waitForURL((url) => url.pathname === '/spazi/interno/posta/da-leggere')
  await row.getByRole('button', { name: 'Segna come letto', exact: true }).waitFor()
  await row.getByRole('link').click()
  await page.waitForURL((url) => url.pathname === `/spazi/interno/posta/da-leggere/conversazione/${id}`)
  await visible(panel.getByText('Ci sono novità per')).first().waitFor()
  await inbox.filter({ hasNotText: /non letti/u }).waitFor()
  await row.waitFor({ state: 'detached' })
  await visible(panel.getByText('Ci sono novità per')).first().waitFor()
  await page.waitForTimeout(2000)
  assert.equal(reads.length, 1, 'Opening an unread thread marks it read once')

  await folder('Tutti').click()
  await page.waitForURL((url) => url.pathname === `/spazi/interno/posta/conversazione/${id}`)
  await visible(panel.getByText('Ci sono novità per')).first().waitFor()
  await row.getByRole('button', { name: 'Segna come da leggere', exact: true }).click()
  await row.getByRole('button', { name: 'Segna come letto', exact: true }).waitFor()
  await inbox.filter({ hasText: /1\s*non letti/u }).waitFor()
  await page.waitForTimeout(2000)
  await page.goto('/spazi/interno/posta')
  await row.getByRole('button', { name: 'Segna come letto', exact: true }).waitFor()
  assert.equal(reads.length, 1, 'Marking the open thread unread sticks')
  await row.getByRole('button', { name: 'Segna come letto', exact: true }).click()
  await row.getByRole('button', { name: 'Segna come da leggere', exact: true }).waitFor()

  await page.goto('/spazi/interno/posta')
  await row.getByRole('button', { name: 'Posticipa', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Domani alle 9' }).click()
  await toast(page, 'Conversazione posticipata').waitFor()
  await row.waitFor({ state: 'detached' })
  await folder('Posticipati').click()
  await page.waitForURL((url) => url.pathname === '/spazi/interno/posta/posticipate')
  await row.getByRole('button', { name: 'Riporta in posta', exact: true }).waitFor()
  await row.getByRole('button', { name: 'Segna come da leggere', exact: true }).click()
  await row.getByRole('button', { name: 'Segna come letto', exact: true }).waitFor()
  await row.getByRole('button', { name: 'Rimuovi dalla posta', exact: true }).click()
  await toast(page, 'Rimosso dalla posta').waitFor()
  await row.waitFor({ state: 'detached' })
  await page.reload()
  await folder('Posticipati').waitFor()
  assert.equal(await row.count(), 0)

  await page.goto(`/spazi/interno/posta/conversazione/${id}`)
  await visible(panel.getByText('Ci sono novità per')).first().waitFor()
  await folder('Da leggere').click()
  await page.waitForURL((url) => url.pathname === `/spazi/interno/posta/da-leggere/conversazione/${id}`)
  await visible(panel.getByText('Ci sono novità per')).first().waitFor()
  await folder('Posticipati').click()
  await page.waitForURL((url) => url.pathname === `/spazi/interno/posta/posticipate/conversazione/${id}`)
  await visible(panel.getByText('Ci sono novità per')).first().waitFor()
  assert.equal(await folder('Posticipati').getAttribute('aria-current'), 'page')

  const FOLLOW = 'Segui conversazione'
  const UNFOLLOW = 'Smetti di seguire la conversazione'
  const bell = (name) => visible(panel.getByRole('button', { name, exact: true }))
  await visible(panel.getByRole('button', { name: new RegExp(`^(?:${FOLLOW}|${UNFOLLOW})$`, 'u') })).waitFor()
  const first = (await bell(FOLLOW).count()) ? FOLLOW : UNFOLLOW
  const second = first === FOLLOW ? UNFOLLOW : FOLLOW
  await bell(first).click()
  await bell(second).waitFor()
  await page.reload()
  await bell(second).waitFor()
  await bell(second).click()
  await bell(first).waitFor()
  assert.deepEqual(app.errors, [])
})
