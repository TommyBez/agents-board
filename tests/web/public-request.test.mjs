import assert from 'node:assert/strict'
import { test } from 'node:test'

import { button, draft, review } from '../../lib/testing/web/space-fixtures.mjs'
import { checkLayout, db, visible, workspace } from './helpers.mjs'

test('a public request opens the one space the administrator chooses, and never Interno', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t, ['giulia'])
  const email = 'anna@example.test'
  const visitor = await app.openPage()
  await visitor.goto('/request-invite')
  await visitor.getByLabel('Email', { exact: true }).fill(email)
  await visitor.getByLabel('Nome e cognome').fill('Anna De Rossi')
  await visitor.getByLabel('Con chi lavori e su che cosa? (facoltativo)').fill('Con Giulia, sui testi di Aurora.')
  await button(visitor, 'Richiedi un invito').click()
  await visitor.getByText('Richiesta ricevuta.').waitFor()
  const notice = await app.mailbox.receive('giulia@example.test')
  assert.match(notice.text, /Anna De Rossi \(anna@example\.test\)[^]+Con Giulia, sui testi di Aurora\./u)

  const studio = await app.signIn('giulia')
  await draft(studio, 'Boreale')
  await studio.goto('/admin')
  const request = studio.getByRole('listitem').filter({ hasText: `Anna De Rossi · ${email}` })
  await button(request, 'Approva').click()
  const space = request.getByRole('combobox', { name: 'Spazio' })
  assert.equal(await space.inputValue(), '')
  assert.deepEqual(await space.locator('option').allTextContents(), ['Scegli uno spazio', 'Interno', 'Boreale', '+ Nuovo spazio'])
  const requestEmail = request.getByLabel('Indirizzo email')
  assert.equal(await requestEmail.inputValue(), email)
  assert.equal(await requestEmail.isEditable(), false)
  await space.selectOption({ label: '+ Nuovo spazio' })
  await request.getByLabel('Nome del cliente').fill('Aurora')
  await request.getByLabel('Su cosa lavorerete?').fill('Rivediamo insieme i testi prima della pubblicazione.')
  await button(request, 'Crea spazio').click()
  await review(request, 'Cliente')
  const aurora = `/spazi/${await space.inputValue()}`
  await request.getByRole('heading', { name: `${email} entra in Aurora come Cliente`, exact: true }).waitFor()
  await request.getByText('Con Giulia, sui testi di Aurora.', { exact: true }).waitFor()
  await checkLayout(studio, 'public-request-summary')
  await button(request, 'Invia invito in Aurora').click()
  await request.waitFor({ state: 'detached' })
  await studio
    .getByRole('status')
    .filter({ hasText: `Invito in Aurora inviato a ${email}.` })
    .waitFor()

  assert.equal(await studio.getByRole('heading', { name: /Richieste di invito/u }).count(), 0)
  await visitor.goto(await app.receiveInvite(email, 'giulia Test'))
  await app.enterCode(visitor, 'anna')
  await visitor.getByRole('heading', { name: 'Entri in Aurora come Cliente', exact: true }).waitFor()
  await button(visitor, 'Accetta e continua').click()
  await visitor.getByText('Profilo visibile in Aurora', { exact: true }).waitFor()
  assert.equal(await visitor.getByLabel('Nome', { exact: true }).inputValue(), 'Anna')
  assert.equal(await visitor.getByLabel('Cognome', { exact: true }).inputValue(), 'De Rossi')
  await visitor.getByText('@anna-de-rossi è disponibile.').waitFor()
  await button(visitor, 'Entra in Aurora').click()
  await visitor.waitForURL(`**${aurora}/c/generale`)
  await visitor.getByRole('region', { name: 'Benvenuto' }).getByRole('heading', { name: 'Ciao Anna', exact: true }).waitFor()
  await visitor.goto('/spazi/interno/c/generale')
  await visible(visitor.getByRole('heading', { name: 'Pagina non disponibile', exact: true })).waitFor()
  await visitor.goto('/')
  await visitor.waitForURL(`${app.origin + aurora}/c/generale`)
  await visible(visitor.getByRole('textbox', { name: 'Scrivi in #generale…' })).waitFor()
  const { rows } = await db.$client.query(
    `SELECT o.name, m.side FROM member m JOIN organization o ON o.id = m."organizationId" JOIN "user" u ON u.id = m."userId" WHERE u.email = $1`,
    [email]
  )
  assert.deepEqual(rows, [{ name: 'Aurora', side: 'client' }])
  assert.deepEqual(app.errors, [])
})
