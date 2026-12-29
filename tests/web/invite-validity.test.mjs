import assert from 'node:assert/strict'
import { test } from 'node:test'

import { expireInvitation } from '../../lib/testing/time.mjs'
import { button, draft, refuseInvitation, send } from '../../lib/testing/web/space-fixtures.mjs'
import { createMember, reinstate, suspend } from '../../lib/testing/workspace.mjs'
import { checkLayout, db, focused, workspace } from './helpers.mjs'

const DESKTOP = { width: 1440, height: 940 }
const heading = (page, name) => page.getByRole('heading', { name, exact: true })

test('invalid invitations and suspended or different accounts cannot join a space', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t, ['giulia'])
  const anna = await createMember(db, 'anna', { internal: false })
  await createMember(db, 'dario', { internal: false })
  const studio = await app.memberPage('giulia')
  const aurora = await draft(studio, 'Aurora')
  const inviteAnna = async () => {
    await studio.goto(`${aurora}/accessi`)
    return await send(app, studio, 'Aurora', 'anna@example.test')
  }
  const row = studio.getByRole('listitem').filter({ hasText: 'anna@example.test' })
  const first = await inviteAnna()

  const client = await app.openPage()
  await client.goto(first)
  await heading(client, 'Hai un invito in Aurora').waitFor()
  await client.getByText('giulia Test ti invita in Aurora come Cliente.', { exact: true }).waitFor()
  await client.getByText('Rivediamo insieme i testi prima della pubblicazione.', { exact: true }).waitFor()
  await client.getByText(/^Vale fino al /u).waitFor()
  assert.equal(await client.getByRole('list', { name: 'Primo accesso' }).count(), 0)
  const invited = client.getByLabel('Email dell’invito')
  assert.equal(await invited.inputValue(), 'anna@example.test')
  assert.equal(await invited.isEditable(), false)
  await checkLayout(client, 'invitation')
  await client.setViewportSize(DESKTOP)

  await t.test('sent again, revoked, expired', async () => {
    await button(row, 'Reinvia').click()
    const second = await app.receiveInvite('anna@example.test', 'giulia Test')
    await refuseInvitation(client, first, 'C’è un invito più recente. Apri l’ultima email.')
    await client.goto(second)
    const request = button(client, 'Invia il codice')
    await request.waitFor()
    await button(row, 'Revoca invito').click()
    await row.getByText('Revocato · Cliente', { exact: true }).waitFor()
    const ended = 'L’invito in Aurora non è più valido. Chiedi a giulia di inviarne un altro.'
    await request.click()
    await client.getByText(ended, { exact: true }).waitFor()
    await refuseInvitation(client, second, ended)
    await checkLayout(client, 'invitation-ended')
    await client.setViewportSize(DESKTOP)
    const third = await inviteAnna()
    await expireInvitation(db, 'anna@example.test')
    await refuseInvitation(client, third, ended)
    await studio.reload()
    await row.getByText('Scaduto · Cliente', { exact: true }).waitFor()
    assert.equal(await button(row, 'Revoca invito').count(), 0)
    await refuseInvitation(client, '/invite?token=un-altro-link', 'Invito non trovato. Apri il link dell’ultima email.')
    await refuseInvitation(client, '/invite', 'Invito non trovato. Apri il link dell’ultima email.')
  })

  const invite = await inviteAnna()

  await t.test('a suspended account', async () => {
    await suspend(db, anna)
    await client.goto(invite)
    await app.enterCode(client, 'anna')
    await client.getByRole('alert').filter({ hasText: 'Il tuo account è sospeso.' }).waitFor()
    await reinstate(db, anna)
  })

  await t.test('another account', async () => {
    const other = await app.openPage()
    await other.goto('/sign-in')
    await app.enterCode(other, 'dario')
    await other.waitForURL('**/spazi')
    await other.goto(invite)
    await heading(other, 'L’invito è per un altro indirizzo email').waitFor()
    await other.getByText('Account attivo · dario@example.test', { exact: true }).waitFor()
    await checkLayout(other, 'invitation-other-account')
    await other.setViewportSize(DESKTOP)
    await button(other, 'Cambia account').click()
    await heading(other, 'Hai un invito in Aurora').waitFor()
    assert.equal(other.url(), invite)
    await app.enterCode(other, 'anna')
    await focused(other, heading(other, 'Entri in Aurora come Cliente'))
    assert.equal(other.url(), invite)
    await other.context().close()
  })
  assert.deepEqual(app.errors, [])
})
