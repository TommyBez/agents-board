import assert from 'node:assert/strict'
import { test } from 'node:test'

import { board } from '@vercel/board'

import { button } from '../../lib/testing/web/space-fixtures.mjs'
import { clientSpace, composer, DESKTOP, missing, post } from './client-space.mjs'
import { checkLayout, toast, visible } from './helpers.mjs'

test('suspending the space and removing a member revoke the corresponding access', { timeout: 240_000 }, async (t) => {
  const { app, studio, client, aurora, here } = await clientSpace(t)
  await post(client, 'Anna writes in Aurora')
  await t.test('a paused space leaves its manager Access alone in the common frame, and its client nothing', async () => {
    const sidebar = studio.getByRole('navigation', { name: 'Navigation' })
    await studio.goto(`${aurora}/access`)
    await button(studio, 'Suspend space').click()
    await studio.getByText(/^Suspend access and notifications for both sides/u).waitFor()
    await button(studio, 'Confirm').click()
    await toast(studio, 'Space suspended.').waitFor()
    await button(studio, 'Reactivate space').waitFor()
    await studio.clock.install()
    const polls = []
    studio.on('request', (request) => {
      const { pathname } = new URL(request.url())
      if (pathname.endsWith('/activity')) {
        polls.push(pathname)
      }
    })
    await Array.fromAsync([here, aurora, `${aurora}/people`, `${aurora}/inbox`], async (address) => {
      await studio.goto(address)
      await studio.waitForURL((url) => url.pathname === `${aurora}/access`)
    })
    await visible(studio.getByRole('heading', { name: 'Space status · Suspended', exact: true })).waitFor()
    await visible(sidebar.getByRole('button', { name: /^Switch space/u })).waitFor()
    await visible(sidebar.getByRole('button', { name: 'Account menu' })).waitFor()
    const links = await visible(sidebar.getByRole('link')).evaluateAll((elements) => elements.map(({ pathname }) => pathname))
    assert.deepEqual(links, ['/spaces', `${aurora}/access`])
    assert.equal(await visible(sidebar.getByRole('button', { name: /^Search|^New|^Agents|^People/u })).count(), 0)
    assert.equal(await visible(sidebar.getByRole('region')).count(), 0)
    await studio.clock.runFor(5000)
    assert.deepEqual(polls, [], 'A closed space does not poll')
    await checkLayout(studio, 'space-closed')
    await studio.setViewportSize(DESKTOP)
    await client.goto(here)
    await missing(client).waitFor()

    await studio.getByText('Reactivating restores valid access.', { exact: true }).waitFor()
    await button(studio, 'Reactivate space').click()
    await toast(studio, 'Space active.').waitFor()
    await button(studio, 'Suspend space').waitFor()
    await visible(sidebar.getByRole('link', { name: /^general/u })).waitFor()
    await client.goto(here)
    await visible(client.getByText('Anna writes in Aurora', { exact: true }))
      .first()
      .waitFor()
  })

  await t.test('whoever is removed with a thread open, a scheduled message and a claimed task gets nothing more', async () => {
    process.env.BOARD_URL = app.boardUrl
    const team = board({})
    const { principal } = await team.me()
    const { task } = await team.as('giulia').tasks.create(aurora.split('/').at(-1), { text: 'Reread the cover', for: `${principal}+anna` })
    const sent = async () => {
      const schedules = await team.schedules({})
      return schedules.filter(({ text }) => text === 'Reminder for Anna').length
    }
    await composer(client).fill('Reminder for Anna')
    await visible(button(client, 'Schedule message')).click()
    await visible(button(client, 'Confirm scheduled message')).click()
    await toast(client, 'Message scheduled').waitFor()
    assert.equal(await sent(), 1)
    await client.goto(`${aurora}/open/${task.id}`)
    const details = visible(client.getByRole('region', { name: 'Task details' }))
    await button(details, 'Claim').click()
    await details.getByText('In progress', { exact: true }).waitFor()

    await studio.goto(`${aurora}/access`)
    const row = studio
      .getByRole('listitem')
      .filter({ has: studio.getByText('Manage access') })
      .filter({ hasText: 'Anna Rossi' })
    await row.getByText('Manage access').click()
    await button(row, 'Remove from space').click()
    await row.getByRole('checkbox', { name: /^Remove @anna/u }).check()
    await button(row, 'Confirm').click()
    await row.waitFor({ state: 'detached' })
    assert.equal(await sent(), 0)
    await studio.goto(`${aurora}/c/general/task`)
    const card = studio.getByRole('link').filter({ hasText: 'Reread the cover' })
    await visible(card.getByText('To do', { exact: true })).waitFor()
    await visible(card.getByText('Anyone', { exact: true })).waitFor()

    await team.as('giulia').reply(task.id, 'News after leaving')
    await missing(client).waitFor({ timeout: 90_000 })
    assert.equal(await client.getByText('News after leaving').count(), 0)
  })
})
