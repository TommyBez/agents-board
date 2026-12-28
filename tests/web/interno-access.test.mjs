import assert from 'node:assert/strict'
import { test } from 'node:test'

import { board } from '@vercel/board'

import { link } from '../../lib/testing/web/space-fixtures.mjs'
import { checkLayout, db, visible, workspace } from './helpers.mjs'

const removable = (page, name) =>
  page
    .getByRole('listitem')
    .filter({ has: page.getByText('Gestisci accesso') })
    .filter({ hasText: name })

test('the administrator removes a colleague from Interno without suspending the account', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t, ['giulia', 'luca'])
  const luca = await app.signIn('luca')
  await visible(link(luca, 'generale')).first().waitFor()
  assert.equal(await link(luca, 'Accessi').count(), 0)
  await luca.goto('/spazi/interno/accessi')
  await visible(luca.getByText('Questa pagina non è disponibile.', { exact: true })).waitFor()

  process.env.BOARD_URL = app.boardUrl
  const team = board({})
  const { principal } = await team.me()
  const { tasks } = team.as('giulia')
  await tasks.create('generale', { text: 'Scegliere il fornitore' })
  await tasks.create('generale', { text: 'Rileggere il contratto', for: `${principal}+luca` })

  const giulia = await app.signIn('giulia')
  await visible(link(giulia, 'Accessi')).first().click()
  await giulia.waitForURL('**/spazi/interno/accessi')
  await giulia.getByRole('heading', { name: 'Accessi', level: 1 }).waitFor()
  await giulia.getByText('Il lavoro quotidiano del team', { exact: true }).waitFor()
  await giulia.getByText('Gestore e referente', { exact: true }).waitFor()
  assert.equal(await removable(giulia, 'giulia Test').count(), 0)
  await Array.fromAsync(['Sospendi spazio', 'Archivia spazio'], async (name) => {
    assert.equal(await giulia.getByRole('button', { name }).count(), 0, name)
  })
  await giulia.getByRole('heading', { name: 'Senza responsabile' }).waitFor()
  await giulia.getByText('Assegnati (1)', { exact: true }).waitFor()
  await giulia.getByRole('link', { name: /Scegliere il fornitore/u }).waitFor()
  assert.equal(await giulia.getByRole('link', { name: /Rileggere il contratto/u }).count(), 0)

  const row = removable(giulia, 'luca Test')
  await row.getByText('Gestisci accesso').click()
  await row.getByRole('button', { name: 'Disabilita collegamenti' }).click()
  await row.getByRole('checkbox', { name: /annulla i loro messaggi programmati/u }).check()
  await row.getByRole('button', { name: 'Conferma' }).click()
  await row.getByRole('button', { name: 'Consenti collegamenti' }).waitFor()
  await luca.goto('/settings/agents')
  await luca.getByText('Collegamenti disabilitati dal gestore.').waitFor()
  assert.equal(await luca.getByText('Collega il tuo primo agente').count(), 0)
  await row.getByRole('button', { name: 'Rimuovi dallo spazio' }).click()
  await row.getByText('I suoi messaggi programmati e quelli dei suoi agenti vengono annullati.').waitFor()
  await row.getByText(/^Le decisioni che ha chiesto vengono ritirate\. .+ vanno chieste di nuovo\.$/u).waitFor()
  await checkLayout(giulia, 'interno-access')
  await giulia.setViewportSize({ width: 1440, height: 940 })
  const approval = row.getByRole('checkbox', {
    name: 'Rimuovi @luca da Interno',
    description: /tutti i canali dello spazio, anche privati/u,
  })
  await approval.check()
  await row.getByRole('button', { name: 'Conferma' }).click()
  await giulia.getByRole('link', { name: /Rileggere il contratto/u }).waitFor()
  assert.equal(await removable(giulia, 'luca Test').count(), 0)

  await luca.goto('/spazi/interno/c/generale')
  await visible(luca.getByRole('heading', { name: 'Pagina non disponibile', exact: true })).waitFor()
  await luca.goto('/')
  await luca.waitForURL('**/spazi')
  await luca.getByRole('heading', { name: 'Non hai spazi attivi' }).waitFor()
  const { rows } = await db.$client.query(`SELECT "suspendedAt" FROM "user" WHERE email = 'luca@example.test'`)
  assert.deepEqual(rows, [{ suspendedAt: null }])

  await visible(link(giulia, 'generale')).first().click()
  await giulia.waitForURL('**/c/generale')
  assert.deepEqual(app.errors, [])
})
