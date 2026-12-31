import assert from 'node:assert/strict'

import { board } from '@vercel/board'

import { homePath } from '../../channels/policy.ts'
import { addClient } from '../spaces.mjs'

export const seedClient = async (app, db, path, handle, firstName) => {
  const slug = path.split('/').at(-1)
  const { rows } = await db.$client.query('SELECT id FROM organization WHERE slug = $1', [slug])
  const { userId } = await addClient(db, rows[0], handle, true)
  await db.$client.query('UPDATE profile SET "firstName" = $1, "lastName" = $2 WHERE "userId" = $3', [firstName, 'Rossi', userId])
  process.env.BOARD_URL = app.boardUrl
  await board({})
    .as(handle)
    .inbox.follow({ channel: homePath(slug) })
  return rows[0].id
}

export const button = (page, name) => page.getByRole('button', { name, exact: true })
export const visible = (locator) => locator.filter({ visible: true }).first()
export const link = (page, name) => page.getByRole('link', { name, exact: true })

export const draft = async (page, name) => {
  await page.goto('/spaces')
  await page.getByText('New space', { exact: true }).click()
  await page.getByLabel('Client name').fill(name)
  await page.getByLabel('What will you work on?').fill("Let's review the copy together before publishing.")
  await button(page, 'Create space').click()
  await page.getByLabel('Email address').waitFor()
  const path = new URL(page.url()).pathname.replace('/access', '')
  assert.match(path, /^\/spaces\/s-[a-f0-9]{24}$/u)
  await button(page, 'View as client').waitFor()
  return path
}

export const openChannel = async (page, name, { isPrivate = false } = {}) => {
  await visible(button(page, 'New channel')).click()
  const dialog = page.getByRole('dialog', { name: 'New channel' })
  await dialog.getByLabel('Channel name').fill(name)
  if (isPrivate) {
    await dialog.getByRole('checkbox', { name: /^Private channel/u }).check()
  }
  await button(dialog, 'Create channel').click()
  await page.waitForURL((url) => url.pathname.endsWith(`/c/${name}`))
}

export const review = async (page, side) => {
  await page.getByRole('radio', { name: side, exact: true }).check()
}

const confirmSend = async (app, page, space, email, inviter = 'giulia Test') => {
  await button(page, `Send invitation to ${space}`).click()
  await page.getByText(`Invitation to ${space} sent to ${email}.`).waitFor()
  return await app.receiveInvite(email, inviter)
}

export const send = async (app, page, space, email, inviter) => {
  if (!(await page.getByLabel('Email address').isVisible())) {
    await page.getByText('Invite person', { exact: true }).click()
  }
  await page.getByLabel('Email address').fill(email)
  await review(page, 'Client')
  return await confirmSend(app, page, space, email, inviter)
}

export const inviteToInternal = async (app, page, email, inviter) => {
  await page.goto('/spaces/internal/access')
  if (!(await page.getByLabel('Email address').isVisible())) {
    await page.getByText('Invite person', { exact: true }).click()
  }
  await page.getByLabel('Email address').fill(email)
  return await confirmSend(app, page, 'Internal', email, inviter)
}

export const accept = async (app, db, url, handle, name, path, { interrupted = false, surname = 'Rossi' } = {}) => {
  const page = await app.openPage()
  await page.goto(url)
  await app.enterCode(page, handle)
  await button(page, 'Accept and continue').waitFor()
  if (interrupted) {
    await page.goto('/')
    await page.getByRole('heading', { name: 'Your invitations' }).waitFor()
    assert.equal(new URL(page.url()).search, '')
  }
  const noAccess = await db.$client.query(`select 1 from member m join "user" u on m."userId"=u.id where u.email=$1`, [
    `${handle}@example.test`,
  ])
  assert.equal(noAccess.rowCount, 0)
  await button(page, 'Accept and continue').click()
  await page.waitForURL('**/onboarding?space=*')
  if (interrupted) {
    await page.goto('/')
    await page.waitForURL(`${app.origin}/onboarding?space=${path.split('/').at(-1)}`)
  }
  await page.locator('#firstName').fill(name)
  await page.locator('#lastName').fill(surname)
  await page.locator('#handle').fill(handle)
  await page.getByRole('button', { name: /^Open /u }).click()
  await page.waitForURL(`${app.origin + path}/c/general`)
  await page.getByRole('region', { name: 'Welcome' }).waitFor()
  return page
}

export const refuseInvitation = async (page, url, problem) => {
  await page.goto(url)
  await page.getByText(problem, { exact: true }).waitFor()
  assert.equal(await button(page, 'Send code').count(), 0)
  assert.equal(await button(page, 'Accept and continue').count(), 0)
  assert.equal(await page.getByRole('link', { name: /invitation/iu }).count(), 0)
}
