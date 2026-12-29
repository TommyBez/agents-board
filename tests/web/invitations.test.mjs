import assert from 'node:assert/strict'
import { test } from 'node:test'

import { button, draft, inviteToInterno, link, refuseInvitation, send } from '../../lib/testing/web/space-fixtures.mjs'
import { createMember } from '../../lib/testing/workspace.mjs'
import { checkLayout, db, focused, visible, workspace } from './helpers.mjs'

const DESKTOP = { width: 1440, height: 940 }
const heading = (page, name) => page.getByRole('heading', { name, exact: true })
const spacesOf = async (handle) => {
  const { rows } = await db.$client.query('SELECT "organizationId" AS space, side FROM member WHERE "userId" = $1', [`user-${handle}`])
  return rows
}

test('an account that exists confirms each invitation, and a link that does not work says why', { timeout: 300_000 }, async (t) => {
  const app = await workspace(t, ['giulia'])
  await createMember(db, 'anna', { internal: false })
  const client = await app.openPage()
  const studio = await app.memberPage('giulia')
  const aurora = await draft(studio, 'Aurora')
  const boreale = await draft(studio, 'Boreale')
  const inviteAnna = async (path, name) => {
    await studio.goto(`${path}/accessi`)
    return await send(app, studio, name, 'anna@example.test')
  }
  const invite = await inviteAnna(aurora, 'Aurora')

  await t.test('a paused space', async () => {
    await studio.goto(`${aurora}/accessi`)
    await button(studio, 'Sospendi spazio').click()
    await studio.getByText(/^Sospendi per entrambe le parti/u).waitFor()
    await button(studio, 'Conferma').click()
    await button(studio, 'Riattiva spazio').waitFor()
    await refuseInvitation(client, invite, 'Aurora è sospeso.')
    await studio.getByText('La riattivazione ripristina gli accessi validi.', { exact: true }).waitFor()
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
    await link(client, 'Home 2 inviti').click()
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
    await link(client, 'Home 1 invito').click()
    await client.waitForURL('**/spazi')
    await heading(client, 'Entri in Boreale come Cliente').waitFor()
    assert.equal(await pending.count(), 1)
    const joined = await spacesOf('anna')
    assert.equal(joined.length, 2)
  })
  assert.deepEqual(app.errors, [])
})
