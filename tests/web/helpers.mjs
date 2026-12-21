import assert from 'node:assert/strict'

import { testDatabase } from '../../lib/testing/database.mjs'
import { openWorkspace } from '../../lib/testing/web/workspace.mjs'

const { TEST_WEB_DEBUG, TEST_WEB_DEV, TEST_WEB_SCREENSHOTS } = process.env
export const production = TEST_WEB_DEV !== '1'

const { db, url } = await testDatabase()
export { db }

export const workspace = async (t, members = ['giulia', 'elisa']) => {
  const app = await openWorkspace({
    db,
    databaseUrl: url,
    members,
    production,
    debug: Boolean(TEST_WEB_DEBUG),
    onClose: (close) => t.after(close),
    report: (message) => t.diagnostic(message),
  })
  t.after(() => {
    assert.deepEqual(app.insights(), [], 'Next.js dev server messages')
  })
  return app
}

export const visible = (locator) => locator.filter({ visible: true })

export const toast = (page, title) => visible(page.getByRole('region', { name: 'Notifications' }).getByText(title, { exact: true }))

export const checkLayout = async (page, name) => {
  await page.evaluate(async () => await document.fonts.ready)
  await Array.fromAsync([320, 390, 1440], async (width) => {
    await page.setViewportSize({ width, height: width < 400 ? 844 : 940 })
    if (TEST_WEB_SCREENSHOTS) {
      await page.screenshot({ path: `${TEST_WEB_SCREENSHOTS}/${name}-${width}.png`, fullPage: true })
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, `${name} at ${width}`)
  })
}
