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
  await draft(studio, 'Aurora')
  const inviteAnna = async () => await send(app, studio, 'Aurora', 'anna@example.test')
  const row = studio.getByRole('listitem').filter({ hasText: 'anna@example.test' })
  const first = await inviteAnna()

  const client = await app.openPage()
  await client.goto(first)
  await heading(client, 'You have an invitation to Aurora').waitFor()
  await client.getByText('giulia Test invites you to Aurora as Client.', { exact: true }).waitFor()
  await client.getByText("Let's review the copy together before publishing.", { exact: true }).waitFor()
  await client.getByText(/^Valid until /u).waitFor()
  assert.equal(await client.getByRole('list', { name: 'First sign-in' }).count(), 0)
  const invited = client.getByLabel('Invitation email')
  assert.equal(await invited.inputValue(), 'anna@example.test')
  assert.equal(await invited.isEditable(), false)
  await checkLayout(client, 'invitation')
  await client.setViewportSize(DESKTOP)

  await t.test('sent again, revoked, expired', async () => {
    await button(row, 'Resend').click()
    const second = await app.receiveInvite('anna@example.test', 'giulia Test')
    await refuseInvitation(client, first, 'There is a newer invitation. Open the latest email.')
    await client.goto(second)
    const request = button(client, 'Send code')
    await request.waitFor()
    await button(row, 'Revoke invitation').click()
    await row.getByText('Revoked · Client', { exact: true }).waitFor()
    const ended = 'The invitation to Aurora is no longer valid. Ask giulia to send another one.'
    await request.click()
    await client.getByText(ended, { exact: true }).waitFor()
    await refuseInvitation(client, second, ended)
    await checkLayout(client, 'invitation-ended')
    await client.setViewportSize(DESKTOP)
    await button(studio, 'Invite another person').click()
    const third = await inviteAnna()
    await expireInvitation(db, 'anna@example.test')
    await refuseInvitation(client, third, ended)
    await studio.reload()
    await row.getByText('Expired · Client', { exact: true }).waitFor()
    assert.equal(await button(row, 'Revoke invitation').count(), 0)
    await refuseInvitation(client, '/invite?token=another-link', 'Invitation not found. Open the link in the latest email.')
    await refuseInvitation(client, '/invite', 'Invitation not found. Open the link in the latest email.')
  })

  const invite = await inviteAnna()

  await t.test('a suspended account', async () => {
    await suspend(db, anna)
    await client.goto(invite)
    await app.enterCode(client, 'anna')
    await client.getByRole('alert').filter({ hasText: 'Your account is suspended.' }).waitFor()
    await reinstate(db, anna)
  })

  await t.test('another account', async () => {
    const other = await app.openPage()
    await other.goto('/sign-in')
    await app.enterCode(other, 'dario')
    await other.waitForURL('**/spaces')
    await other.goto(invite)
    await heading(other, 'The invitation is for another email address').waitFor()
    await other.getByText('Active account · dario@example.test', { exact: true }).waitFor()
    await checkLayout(other, 'invitation-other-account')
    await other.setViewportSize(DESKTOP)
    await button(other, 'Switch account').click()
    await heading(other, 'You have an invitation to Aurora').waitFor()
    assert.equal(other.url(), invite)
    await app.enterCode(other, 'anna')
    await focused(other, heading(other, 'Join Aurora as Client'))
    assert.equal(other.url(), invite)
    await other.context().close()
  })
  assert.deepEqual(app.errors, [])
})
