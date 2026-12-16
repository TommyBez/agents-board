import { test } from 'node:test'
import assert from 'node:assert/strict'
import { testDatabase } from '../../lib/testing/database.mjs'
import { button, draft, link } from './space-fixtures.mjs'
import { workspace } from './workspace.mjs'

const { db, skip } = await testDatabase()
if (skip) throw new Error('test:web requires TEST_DATABASE_URL pointing to a disposable PostgreSQL database')
const visible = (locator) => locator.filter({ visible: true }).first()

async function blocked(table, run) {
  const client = await db.connect()
  try {
    await client.query('begin')
    await client.query(`lock table ${table} in access exclusive mode`)
    await run()
  } finally {
    await client.query('rollback')
    client.release()
  }
}

test('a slow query leaves the other sections of the page usable', { timeout: 180_000 }, async (t) => {
  const app = await workspace(t, db)
  const page = await app.signIn('giulia')
  const loading = (name) => visible(page.getByRole('status').filter({ hasText: name }))
  const open = (path) => page.goto(path, { waitUntil: 'commit' })
  const path = await draft(page, 'Aurora', 'anna')
  await db.query('update member set "welcomedAt"=now()')

  await blocked('space_read', async () => {
    await open(path)
    await visible(page.getByRole('heading', { name: 'Chi risponde' })).waitFor()
    await visible(page.getByLabel('Cerca in Richieste')).waitFor()
    await loading('Caricamento dell’elenco').waitFor()

    await open(path + '/accessi')
    await visible(page.getByRole('heading', { name: 'Chi partecipa' })).waitFor()
    await visible(button(page, 'Sospendi spazio')).waitFor()
    await loading('Caricamento degli incarichi aperti').waitFor()

    await open('/spazi')
    await visible(page.getByRole('link', { name: /Aurora/ })).waitFor()
    await loading('Caricamento delle richieste da seguire').waitFor()
  })
  await visible(page.getByText('Tutto in pari.')).waitFor()

  await blocked('invite_request', async () => {
    await open('/admin')
    await visible(page.getByRole('heading', { name: 'Membri (2)' })).waitFor()
    await visible(page.getByRole('heading', { name: 'Richieste di invito', exact: true })).waitFor()
    assert.equal(await page.getByRole('heading', { name: 'Richieste di invito (0)' }).count(), 0)
  })
  await visible(page.getByRole('heading', { name: 'Richieste di invito (0)' })).waitFor()

  await page.goto(path)
  await visible(page.getByText('Nessun destinatario disponibile.')).waitFor()
  await link(page, 'Invita una persona').waitFor()

  await page.goto(path + '?prima=scaduto')
  await visible(page.getByText('La pagina richiesta è scaduta.')).waitFor()
  await visible(page.getByText('Nessun destinatario disponibile.')).waitFor()
  assert.equal(new URL(page.url()).search, '?pagina=scaduta')
  assert.deepEqual(app.errors, [])
})
