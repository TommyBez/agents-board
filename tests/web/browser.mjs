import assert from 'node:assert/strict'
import { testDatabase } from '../../lib/testing/database.mjs'
import { openWorkspace } from '../../lib/testing/web/workspace.mjs'

const { TEST_WEB_DEBUG, TEST_WEB_PRODUCTION, TEST_WEB_SCREENSHOTS } = process.env
export const production = TEST_WEB_PRODUCTION === '1'

const { db, url } = await testDatabase()
export { db }

export function workspace(t, members = ['giulia', 'elisa']) {
  return openWorkspace({
    db,
    databaseUrl: url,
    members,
    production,
    debug: Boolean(TEST_WEB_DEBUG),
    onClose: (close) => t.after(close),
    report: (message) => t.diagnostic(message),
  })
}

export function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
}

export async function checkLayout(page, name) {
  await page.evaluate(() => document.fonts.ready)
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: width < 400 ? 844 : 940 })
    if (TEST_WEB_SCREENSHOTS) await page.screenshot({ path: `${TEST_WEB_SCREENSHOTS}/${name}-${width}.png`, fullPage: true })
    assert.equal(await overflow(page), 0, `${name} at ${width}`)
  }
}

export function captureLast(app, pages) {
  if (!TEST_WEB_SCREENSHOTS) return
  app.cleanup.push(async () => {
    for (const [name, page] of Object.entries(pages)) {
      if (!page.isClosed()) await page.screenshot({ path: `${TEST_WEB_SCREENSHOTS}/last-${name}.png`, fullPage: true }).catch(() => undefined)
    }
  })
}
