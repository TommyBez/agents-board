import assert from 'node:assert/strict'

import { button, follow, link } from './page.mjs'

export const draft = async (page, name, handle) => {
  await page.goto('/spazi')
  await page.getByText('Nuovo spazio cliente', { exact: true }).click()
  await page.getByLabel('Nome del cliente').fill(name)
  await page.getByLabel('Su cosa lavorerete?').fill('Rivediamo insieme i testi prima della pubblicazione.')
  await page.getByLabel('Email del primo contatto').fill(`${handle}@example.test`)
  await button(page, 'Salva bozza').click()
  await button(page, 'Attiva spazio').waitFor()
  const path = new URL(page.url()).pathname.replace('/accessi', '')
  assert.match(path, /^\/spazi\/s-[a-f0-9]{24}$/u)
  await button(page, 'Attiva spazio').click()
  await link(page, 'Vedi come il cliente').waitFor()
  return path
}

export const send = async (app, page, email, inviter = 'giulia Test') => {
  await button(page, 'Controlla invito').first().click()
  await button(page, 'Invia invito').click()
  await page.getByText(`Invito inviato a ${email}.`, { exact: false }).waitFor()
  return app.receiveInvite(email, inviter)
}

export const accept = async (app, url, handle, name, path, surname = 'Rossi') => {
  const page = await app.openPage()
  await page.goto(url)
  await app.enterCode(page, handle)
  await button(page, 'Accetta e continua').waitFor()
  const noAccess = await app.db.$client.query(`select 1 from member m join "user" u on m."userId"=u.id where u.email=$1`, [
    `${handle}@example.test`,
  ])
  assert.equal(noAccess.rowCount, 0)
  await follow(button(page, 'Accetta e continua'), '/onboarding?spazio=*')
  await page.locator('#firstName').fill(name)
  await page.locator('#lastName').fill(surname)
  await page.locator('#handle').fill(handle)
  await follow(button(page, 'Entra nello spazio'), path)
  await link(page, 'Scrivi tu').waitFor()
  return page
}
