import assert from 'node:assert/strict'

import { testDatabase } from '../../lib/testing/database.mjs'
import { openWorkspace } from '../../lib/testing/web/workspace.mjs'

const { TEST_WEB_DEBUG, TEST_WEB_DEV, TEST_WEB_SCREENSHOTS, TEST_WEB_TRACE_DIR } = process.env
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
    report: ({ url: address, status }) => {
      t.diagnostic(`${new URL(address).pathname} returned ${status}`)
    },
    trace: TEST_WEB_TRACE_DIR && {
      dir: TEST_WEB_TRACE_DIR,
      name: `${t.name.replaceAll(/[^a-z0-9]+/giu, '-').slice(0, 60)}-trace`,
      keep: () => Boolean(t.error) || app.insights().length > 0,
    },
  })
  t.after(() => {
    assert.deepEqual(app.insights(), [], 'Next.js dev server messages')
  })
  return app
}

export const visible = (locator) => locator.filter({ visible: true })

export const openChannelListening = async (page, space) => {
  await Promise.all([
    page.waitForRequest((request) => {
      const { pathname, searchParams } = new URL(request.url())
      return pathname === `/api${space}/activity` && searchParams.has('after')
    }),
    page.goto(`${space}/c/general`),
  ])
}

export const inboxPair = async (app) => {
  const [page, elisa] = await Promise.all([app.memberPage('giulia'), app.openInternal('elisa')])
  await page.clock.install()
  await openChannelListening(page, '/spaces/internal')
  return { page, elisa }
}

export const button = (scope, name) => visible(scope.getByRole('button', { name, exact: true })).first()
export const article = (scope, text) => visible(scope.getByRole('article').filter({ hasText: text })).first()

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

export const described = async (page, field, description) => {
  await field.waitFor()
  await page.waitForFunction(
    ([element, expected]) => document.querySelector(`[id="${element.getAttribute('aria-describedby')}"]`)?.textContent === expected,
    [await field.elementHandle(), description]
  )
}

export const focused = async (page, locator) => {
  await locator.waitFor()
  await page.waitForFunction((element) => element.contains(document.activeElement), await locator.elementHandle())
}

export const parallelViews = async (app, page, views, visit) => {
  const storageState = await page.context().storageState()
  const check = async (group) => {
    const tab = await app.openPage({ storageState, reducedMotion: 'reduce' })
    await visit(tab, group)
    await tab.context().close()
  }
  const middle = Math.ceil(views.length / 2)
  await Promise.all([check(views.slice(0, middle)), check(views.slice(middle))])
}

export const threadUrl = (view) => (location) => new RegExp(`^${view}/conversation/[^/]+$`, 'u').test(location.pathname)

export const composeTask = async (page, text) => {
  const composer = page.getByRole('dialog', { name: 'New task' })
  await composer.waitFor()
  await composer.getByLabel('What needs to be done?').fill(text)
  return composer
}
