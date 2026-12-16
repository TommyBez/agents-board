import assert from 'node:assert/strict'
import { test } from 'node:test'
import { testDatabase } from '../../lib/testing/database.mjs'
import { workspace } from './workspace.mjs'

const { db, skip } = await testDatabase()
if (skip) throw new Error('test:web requires TEST_DATABASE_URL pointing to a disposable PostgreSQL database')

test(
  'the first administrator and a person requesting access finish onboarding through all four email templates',
  { timeout: 150_000 },
  async (t) => {
    const app = await workspace(t, db, [])
    const admin = await app.openPage()
    const adminEmail = 'giulia@example.test'
    const enter = async (page) => {
      await page.getByRole('button', { name: 'Entra in T-Board' }).click()
      await page.waitForURL('**/c/generale')
      await page.getByRole('heading', { name: 'generale' }).first().waitFor()
    }
    await admin.goto('/sign-up/admin')
    await admin.getByRole('button', { name: 'Sono l’amministratore' }).click()
    await admin.goto(await app.receiveInvite(adminEmail))
    await app.enterCode(admin, 'giulia')
    await admin.waitForURL('**/onboarding')
    await admin.locator('#firstName').fill('Giulia')
    await admin.locator('#lastName').fill('Mori')
    await enter(admin)

    const member = await app.openPage()
    const email = 'luca@example.test'
    await member.goto('/request-invite')
    await member.locator('#email').fill(email)
    await member.locator('#name').fill('Luca De Luca')
    const note = 'Revisione note 2.4\n' + 'X'.repeat(650)
    await member.locator('#note').fill(note)
    await member.getByRole('button', { name: 'Richiedi un invito' }).click()
    await member.getByText('Richiesta ricevuta.').waitFor()
    const notice = await app.mailbox.receive(adminEmail)
    assert.ok(notice.text.includes(app.origin + '/admin') && notice.text.includes(email))
    const preview = await app.openPage()
    await preview.setContent(notice.html)
    assert.ok((await preview.locator('body').textContent()).includes('X'.repeat(650)))
    for (const width of [320, 390, 640]) {
      await preview.setViewportSize({ width, height: 800 })
      assert.ok(await preview.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Email overflows at ${width}px`)
    }
    await preview.close()
    await admin.goto('/admin')
    await admin.getByText('Revisione note 2.4').waitFor()
    await admin.getByRole('button', { name: 'Approva e invita' }).click()
    await member.goto(await app.receiveInvite(email, 'Giulia Mori'))
    await app.enterCode(member, 'luca')
    await member.waitForURL('**/onboarding')
    await member.reload()
    assert.equal(await member.locator('#firstName').inputValue(), 'Luca')
    assert.equal(await member.locator('#lastName').inputValue(), 'De Luca')
    assert.equal(await member.locator('#handle').inputValue(), 'luca-de-luca')
    await enter(member)
    assert.equal(await app.mailbox.count(), 5)
    assert.deepEqual(app.errors, [])
  },
)
