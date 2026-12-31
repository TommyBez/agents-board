import assert from 'node:assert/strict'
import { test } from 'node:test'

import { instant } from '@next/playwright'

import { visible, workspace } from './helpers.mjs'

test(
  'a member signs in, writes, moves between client spaces and the workspace, and archives a channel',
  { timeout: 240_000 },
  async (t) => {
    const app = await workspace(t, ['giulia'])
    const page = await app.signIn('giulia')
    const sidebar = page.getByRole('navigation', { name: 'Navigation' })
    const channelLink = (name) => sidebar.getByRole('link', { name, exact: true })
    const heading = (name) => visible(page.getByRole('heading', { name, exact: true, level: 1 })).first()

    await instant(page, async () => {
      await page.reload()
      await sidebar.waitFor()
    })

    await visible(page.getByRole('textbox', { name: 'Write in #general…' })).fill('First test of the day')
    await visible(page.getByRole('button', { name: 'Send', exact: true })).click()
    await visible(page.getByRole('article').filter({ hasText: 'First test of the day' })).waitFor()

    const returnFromSpaces = async () => {
      await page.waitForURL((url) => url.pathname === '/spaces')
      await visible(sidebar.getByRole('link', { name: /^Internal/u })).click()
      await page.waitForURL((url) => url.pathname === '/spaces/internal/c/general')
      await heading('general').waitFor()
      await visible(page.getByRole('article').filter({ hasText: 'First test of the day' })).waitFor()
      assert.deepEqual(app.errors, [])
    }
    await sidebar.getByRole('button', { name: /^Switch space Internal/u }).click()
    await page.getByRole('link', { name: 'Home', exact: true }).click()
    await returnFromSpaces()
    await page.goto('/spaces')
    await returnFromSpaces()

    await page.getByRole('button', { name: 'New channel', exact: true }).click()
    await page.getByRole('dialog').getByLabel('Channel name').fill('launch-app')
    await page.getByRole('dialog').getByRole('button', { name: 'Create channel', exact: true }).click()
    await page.waitForURL((url) => url.pathname === '/spaces/internal/c/launch-app')
    await heading('launch-app').waitFor()
    await channelLink('launch-app').waitFor()

    await visible(page.getByRole('button', { name: 'Archive #launch-app', exact: true })).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Archive channel', exact: true }).click()
    await page.waitForURL((url) => url.pathname === '/spaces/internal/c/general' && url.search === '')
    await heading('general').waitFor()
    await channelLink('general').waitFor()
    assert.equal(await channelLink('launch-app').count(), 0)
    assert.deepEqual(app.errors, [])
  }
)
