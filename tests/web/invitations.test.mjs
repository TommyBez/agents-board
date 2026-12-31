import assert from 'node:assert/strict'
import { test } from 'node:test'

import { button, draft, inviteToInternal, link, refuseInvitation, send } from '../../lib/testing/web/space-fixtures.mjs'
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
  const borealis = await draft(studio, 'Borealis')
  const inviteAnna = async (path, name) => {
    await studio.goto(`${path}/access`)
    return await send(app, studio, name, 'anna@example.test')
  }
  const invite = await inviteAnna(aurora, 'Aurora')

  await t.test('a paused space', async () => {
    await studio.goto(`${aurora}/access`)
    await button(studio, 'Suspend space').click()
    await studio.getByText(/^Suspend access and notifications for both sides/u).waitFor()
    await button(studio, 'Confirm').click()
    await button(studio, 'Reactivate space').waitFor()
    await refuseInvitation(client, invite, 'Aurora is suspended.')
    await studio.getByText('Reactivating restores valid access.', { exact: true }).waitFor()
    await button(studio, 'Reactivate space').click()
    await button(studio, 'Suspend space').waitFor()
    await client.goto(invite)
    await heading(client, 'You have an invitation to Aurora').waitFor()
  })

  await app.enterCode(client, 'anna')
  await focused(client, heading(client, 'Join Aurora as Client'))
  assert.equal(client.url(), invite)
  assert.equal(await client.getByRole('list', { name: 'First sign-in' }).count(), 0)
  assert.deepEqual(await spacesOf('anna'), [])
  await checkLayout(client, 'invitation-confirm')
  await client.setViewportSize(DESKTOP)
  await button(client, 'Accept and continue').focus()
  await client.keyboard.press('Enter')
  await client.waitForURL(`${app.origin + aurora}/c/general`)
  await visible(heading(client, 'Hi anna')).waitFor()

  await t.test('accepted, in the same browser and in a new one', async () => {
    await client.goto(invite)
    await client.waitForURL(`${app.origin + aurora}/c/general`)
    const elsewhere = await app.openPage()
    await elsewhere.goto(invite)
    await elsewhere.waitForURL('**/sign-in?space=*')
    await app.enterCode(elsewhere, 'anna')
    await elsewhere.waitForURL(`${app.origin + aurora}/c/general`)
    await elsewhere.context().close()
  })

  await t.test('several invitations', async () => {
    const switcher = visible(client.getByRole('button', { name: /^Switch space/u }))
    assert.doesNotMatch(await switcher.textContent(), /Updates/u)
    await inviteAnna(borealis, 'Borealis')
    await inviteToInternal(app, studio, 'anna@example.test')

    await client.goto(aurora)
    await visible(button(client, 'Switch space Aurora Updates in other spaces')).click()
    await link(client, 'Home 2 invitations').click()
    await client.waitForURL('**/spaces')
    await heading(client, 'Your invitations').waitFor()
    const pending = client.getByRole('listitem').filter({ has: button(client, 'Accept and continue') })
    assert.equal(await pending.count(), 2)
    await checkLayout(client, 'invitations-waiting')
    await client.setViewportSize(DESKTOP)
    await client.getByRole('button', { name: 'Accept and continue', description: 'Join Internal as Team' }).click()
    await client.waitForURL('**/c/general')
    await visible(button(client, 'Switch space Internal Updates in other spaces')).waitFor()
    await checkLayout(client, 'internal-invitation-notice')
    await client.setViewportSize(DESKTOP)
    await visible(button(client, 'Switch space Internal Updates in other spaces')).click()
    await link(client, 'Home 1 invitation').click()
    await client.waitForURL('**/spaces')
    await heading(client, 'Join Borealis as Client').waitFor()
    assert.equal(await pending.count(), 1)
    const joined = await spacesOf('anna')
    assert.equal(joined.length, 2)
  })
  assert.deepEqual(app.errors, [])
})
