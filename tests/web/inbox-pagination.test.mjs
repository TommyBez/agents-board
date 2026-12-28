import assert from 'node:assert/strict'
import { test } from 'node:test'

import { board } from '@vercel/board'

import { visible, workspace } from './helpers.mjs'

const button = (scope, name) => visible(scope.getByRole('button', { name, exact: true })).first()

test('live updates keep the boundary conversation and older pages in Posta', { timeout: 120_000 }, async (t) => {
  const app = await workspace(t)
  const page = await app.signIn('giulia')
  process.env.BOARD_URL = app.boardUrl
  const elisa = board({}).as('elisa')
  await button(page, 'Segui il canale in posta').click()
  await visible(page.getByText('Ora segui #generale')).first().waitFor()
  const send = async (index) => await elisa.post('generale', { text: `Posta numero ${index}.`, noSync: true })
  const posts = await Array.fromAsync({ length: 41 }, async (_, index) => await send(index))
  await page.goto('/spazi/interno/posta')
  const rows = visible(page.getByRole('main')).getByRole('article').filter({ hasText: 'Posta numero' })
  await button(page, 'Carica altre conversazioni').click()
  await rows.nth(40).waitFor()
  await send(41)
  await rows.filter({ hasText: 'Posta numero 41.' }).waitFor()
  await rows.nth(41).waitFor({ timeout: 5000 })
  assert.equal(await rows.filter({ hasText: 'Posta numero 1.' }).count(), 1)
  assert.equal(await rows.filter({ hasText: 'Posta numero 0.' }).count(), 1)
  const oldest = rows.filter({ hasText: 'Posta numero 0.' })
  await button(oldest, 'Segna come letto').waitFor()
  await board({}).as('giulia').inbox.mark(posts[0].id)
  await button(oldest, 'Segna come da leggere').waitFor({ timeout: 10_000 })
  await board({}).as('giulia').inbox.remove(posts[0].id)
  await oldest.waitFor({ state: 'detached', timeout: 10_000 })
  assert.equal(await rows.count(), 41)
  assert.deepEqual(app.errors, [])
})
