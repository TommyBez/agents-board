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
  await page.goto('/spazi')
  await page.getByText('Nuovo spazio', { exact: true }).click()
  await page.getByLabel('Nome del cliente').fill(name)
  await page.getByLabel('Su cosa lavorerete?').fill('Rivediamo insieme i testi prima della pubblicazione.')
  await button(page, 'Crea spazio').click()
  await page.getByLabel('Indirizzo email').waitFor()
  const path = new URL(page.url()).pathname.replace('/accessi', '')
  assert.match(path, /^\/spazi\/s-[a-f0-9]{24}$/u)
  await button(page, 'Vedi come il cliente').waitFor()
  return path
}

export const openChannel = async (page, name, { isPrivate = false } = {}) => {
  await visible(button(page, 'Nuovo canale')).click()
  const dialog = page.getByRole('dialog', { name: 'Nuovo canale' })
  await dialog.getByLabel('Nome del canale').fill(name)
  if (isPrivate) {
    await dialog.getByRole('checkbox', { name: /^Canale privato/u }).check()
  }
  await button(dialog, 'Crea canale').click()
  await page.waitForURL((url) => url.pathname.endsWith(`/c/${name}`))
}

export const review = async (page, side) => {
  await page.getByRole('radio', { name: side, exact: true }).check()
}

const confirmSend = async (app, page, space, email, inviter = 'giulia Test') => {
  await button(page, `Invia invito in ${space}`).click()
  await page.getByText(`Invito in ${space} inviato a ${email}.`).waitFor()
  return await app.receiveInvite(email, inviter)
}

export const send = async (app, page, space, email, inviter) => {
  if (!(await page.getByLabel('Indirizzo email').isVisible())) {
    await page.getByText('Invita persona', { exact: true }).click()
  }
  await page.getByLabel('Indirizzo email').fill(email)
  await review(page, 'Cliente')
  return await confirmSend(app, page, space, email, inviter)
}

export const inviteToInterno = async (app, page, email, inviter) => {
  await page.goto('/spazi/interno/accessi')
  if (!(await page.getByLabel('Indirizzo email').isVisible())) {
    await page.getByText('Invita persona', { exact: true }).click()
  }
  await page.getByLabel('Indirizzo email').fill(email)
  return await confirmSend(app, page, 'Interno', email, inviter)
}

export const accept = async (app, db, url, handle, name, path, { interrupted = false, surname = 'Rossi' } = {}) => {
  const page = await app.openPage()
  await page.goto(url)
  await app.enterCode(page, handle)
  await button(page, 'Accetta e continua').waitFor()
  if (interrupted) {
    await page.goto('/')
    await page.getByRole('heading', { name: 'I tuoi inviti' }).waitFor()
    assert.equal(new URL(page.url()).search, '')
  }
  const noAccess = await db.$client.query(`select 1 from member m join "user" u on m."userId"=u.id where u.email=$1`, [
    `${handle}@example.test`,
  ])
  assert.equal(noAccess.rowCount, 0)
  await button(page, 'Accetta e continua').click()
  await page.waitForURL('**/onboarding?spazio=*')
  if (interrupted) {
    await page.goto('/')
    await page.waitForURL(`${app.origin}/onboarding?spazio=${path.split('/').at(-1)}`)
  }
  await page.locator('#firstName').fill(name)
  await page.locator('#lastName').fill(surname)
  await page.locator('#handle').fill(handle)
  await page.getByRole('button', { name: /^Entra in /u }).click()
  await page.waitForURL(`${app.origin + path}/c/generale`)
  await page.getByRole('region', { name: 'Benvenuto' }).waitFor()
  return page
}

export const refuseInvitation = async (page, url, problem) => {
  await page.goto(url)
  await page.getByText(problem, { exact: true }).waitFor()
  assert.equal(await button(page, 'Invia il codice').count(), 0)
  assert.equal(await button(page, 'Accetta e continua').count(), 0)
  assert.equal(await page.getByRole('link', { name: /invito/iu }).count(), 0)
}
