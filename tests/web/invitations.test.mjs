import assert from 'node:assert/strict'
import { test } from 'node:test'

import { expireInvitation } from '../../lib/testing/time.mjs'
import { button, draft, inviteToInterno, link, send } from '../../lib/testing/web/space-fixtures.mjs'
import { createMember, reinstate, suspend } from '../../lib/testing/workspace.mjs'
import { checkLayout, db, focused, visible, workspace } from './helpers.mjs'

const DESKTOP = { width: 1440, height: 940 }
const heading = (page, name) => page.getByRole('heading', { name, exact: true })
const refusal = async (page, url, problem) => {
  await page.goto(url)
  await page.getByText(problem, { exact: true }).waitFor()
  assert.equal(await button(page, 'Invia il codice').count(), 0)
  assert.equal(await button(page, 'Accetta e continua').count(), 0)
  assert.equal(await page.getByRole('link', { name: /invito/iu }).count(), 0)
}
const spacesOf = async (handle) => {
  const { rows } = await db.$client.query('SELECT "organizationId" AS space, side FROM member WHERE "userId" = $1', [`user-${handle}`])
  return rows
}

test('an account that exists confirms each invitation, and a link that does not work says why', { timeout: 300_000 }, async (t) => {
  const app = await workspace(t, ['giulia'])
  const anna = await createMember(db, 'anna', { internal: false })
  await createMember(db, 'dario', { internal: false })
  const studio = await app.signIn('giulia')
  const aurora = await draft(studio, 'Aurora', 'anna')
  const boreale = await draft(studio, 'Boreale', 'anna')
  const inviteAnna = async (path, name) => {
    await studio.goto(`${path}/accessi`)
    await studio.getByLabel('Indirizzo email').fill('anna@example.test')
    return await send(app, studio, name, 'anna@example.test')
  }
  const row = studio.getByRole('listitem').filter({ hasText: 'anna@example.test' })
  const first = await inviteAnna(aurora, 'Aurora')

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
    await refusal(client, first, 'C’è un invito più recente. Apri l’ultima email.')
    await client.goto(second)
    const request = button(client, 'Invia il codice')
    await request.waitFor()
    await button(row, 'Revoca invito').click()
    await row.getByText('Revocato · Cliente', { exact: true }).waitFor()
    const ended = 'L’invito in Aurora non è più valido. Chiedi a giulia di inviarne un altro.'
    await request.click()
    await client.getByText(ended, { exact: true }).waitFor()
    await refusal(client, second, ended)
    await checkLayout(client, 'invitation-ended')
    await client.setViewportSize(DESKTOP)
    const third = await inviteAnna(aurora, 'Aurora')
    await expireInvitation(db, 'anna@example.test')
    await refusal(client, third, ended)
    await studio.reload()
    await row.getByText('Scaduto · Cliente', { exact: true }).waitFor()
    assert.equal(await button(row, 'Revoca invito').count(), 0)
    await refusal(client, '/invite?token=un-altro-link', 'Invito non trovato. Apri il link dell’ultima email.')
    await refusal(client, '/invite', 'Invito non trovato. Apri il link dell’ultima email.')
  })

  const invite = await inviteAnna(aurora, 'Aurora')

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

  await t.test('a paused space', async () => {
    await studio.goto(`${aurora}/accessi`)
    await button(studio, 'Sospendi spazio').click()
    await studio.getByRole('checkbox', { name: /^Sospendi per entrambe le parti/u }).check()
    await button(studio, 'Conferma').click()
    await button(studio, 'Riattiva spazio').waitFor()
    await refusal(client, invite, 'Aurora è sospeso.')
    await studio.getByRole('checkbox', { name: /^Ho controllato partecipanti/u }).check()
    await button(studio, 'Riattiva spazio').click()
    await button(studio, 'Sospendi spazio').waitFor()
    await client.goto(invite)
    await heading(client, 'Hai un invito in Aurora').waitFor()
  })

  await app.enterCode(client, 'anna')
  await focused(client, heading(client, 'Entri in Aurora come Cliente'))
  assert.equal(client.url(), invite)
  assert.equal(await client.getByRole('list', { name: 'Primo accesso' }).count(), 0)
  assert.deepEqual(await spacesOf('anna'), [])
  await checkLayout(client, 'invitation-confirm')
  await client.setViewportSize(DESKTOP)
  await button(client, 'Accetta e continua').focus()
  await client.keyboard.press('Enter')
  await client.waitForURL(`${app.origin + aurora}/c/generale`)
  await visible(heading(client, 'Ciao anna')).waitFor()

  await t.test('accepted, in the same browser and in a new one', async () => {
    await client.goto(invite)
    await client.waitForURL(`${app.origin + aurora}/c/generale`)
    const elsewhere = await app.openPage()
    await elsewhere.goto(invite)
    await elsewhere.waitForURL('**/sign-in?spazio=*')
    await app.enterCode(elsewhere, 'anna')
    await elsewhere.waitForURL(`${app.origin + aurora}/c/generale`)
    await elsewhere.context().close()
  })

  await t.test('several invitations', async () => {
    const switcher = visible(client.getByRole('button', { name: /^Cambia spazio/u }))
    assert.doesNotMatch(await switcher.textContent(), /Novità/u)
    await inviteAnna(boreale, 'Boreale')
    await inviteToInterno(app, studio, 'anna@example.test')

    await client.goto(aurora)
    await visible(button(client, 'Cambia spazio Aurora Novità in altri spazi')).click()
    await link(client, 'Hai 2 inviti da accettare').click()
    await client.waitForURL('**/spazi')
    await heading(client, 'I tuoi inviti').waitFor()
    const pending = client.getByRole('listitem').filter({ has: button(client, 'Accetta e continua') })
    assert.equal(await pending.count(), 2)
    await checkLayout(client, 'invitations-waiting')
    await client.setViewportSize(DESKTOP)
    await client.getByRole('button', { name: 'Accetta e continua', description: 'Entri in Interno come Team' }).click()
    await client.waitForURL('**/c/generale')
    await visible(button(client, 'Cambia spazio Interno Novità in altri spazi')).waitFor()
    await checkLayout(client, 'interno-invitation-notice')
    await client.setViewportSize(DESKTOP)
    await visible(button(client, 'Cambia spazio Interno Novità in altri spazi')).click()
    await link(client, 'Hai 1 invito da accettare').click()
    await client.waitForURL('**/spazi')
    await heading(client, 'Entri in Boreale come Cliente').waitFor()
    assert.equal(await pending.count(), 1)
    const joined = await spacesOf('anna')
    assert.equal(joined.length, 2)
  })
  assert.deepEqual(app.errors, [])
})
