import assert from 'node:assert/strict'

export const button = (page, name) => page.getByRole('button', { name, exact: true })
export const visible = (locator) => locator.filter({ visible: true }).first()
export const link = (page, name) => page.getByRole('link', { name, exact: true })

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
  await button(page, 'Entra nello spazio').click()
  await page.waitForURL(app.origin + path)
  await link(page, 'Scrivi tu').waitFor()
  return page
}
