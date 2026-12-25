import assert from 'node:assert/strict'

import { closeAll } from '../../lib/testing/cleanup.mjs'
import { button, dialog, follow, textbox } from '../../lib/testing/web/page.mjs'
import { openWorkspace } from '../../lib/testing/web/workspace.mjs'

const { TEST_WEB_DEBUG, TEST_WEB_DEV, TEST_WEB_SCREENSHOTS, TEST_WEB_TRACE_DIR } = process.env
export const production = TEST_WEB_DEV !== '1'

export const SECTIONS = [
  { path: '/posta', name: /^In arrivo/u, title: 'In arrivo', skeletons: ['Caricamento della posta…'] },
  { path: '/lavoro', title: 'Il mio lavoro', skeletons: ['Caricamento dei task…'] },
  { path: '/progetti', title: 'Progetti', skeletons: ['Caricamento dei task…'] },
  { path: '/programmati', title: 'Programmati', skeletons: ['Caricamento degli invii programmati…'] },
  { path: '/persone/elisa', name: /^elisa/u, title: /^Task di/u, skeletons: ['Caricamento dei task…'] },
]

export const workspace = async (t, members = ['giulia', 'elisa']) => {
  const cleanup = []
  t.after(async () => {
    assert.deepEqual(await closeAll(cleanup), [])
  })
  const app = await openWorkspace({
    cleanup,
    members,
    production,
    debug: Boolean(TEST_WEB_DEBUG),
    report: ({ url, status }) => {
      t.diagnostic(`${new URL(url).pathname} returned ${status}`)
    },
    trace: TEST_WEB_TRACE_DIR && {
      dir: TEST_WEB_TRACE_DIR,
      name: `${t.name.replaceAll(/[^a-z0-9]+/giu, '-').slice(0, 60)}-trace`,
      keep: () => Boolean(t.error) || app.errors.length + app.insights().length > 0,
    },
  })
  t.after(() => {
    assert.deepEqual(app.errors, [])
    assert.deepEqual(app.insights(), [], 'Next.js dev server messages')
  })
  return app
}

export const sidebar = (page) => page.getByRole('navigation', { name: 'Navigazione' })
export const conversation = (page) => page.getByRole('region', { name: 'Conversazione' })
export const toast = (page, title) => page.getByRole('region', { name: 'Notifications' }).getByText(title, { exact: true })

export const write = async (page, text) => {
  const main = page.getByRole('main')
  await textbox(main, 'Scrivi in #generale…').fill(text)
  await button(main, 'Invia').click()
  const message = main.getByRole('article').filter({ has: page.getByText(text, { exact: true }) })
  await message.waitFor()
  return message
}

export const createChannel = async (page, name) => {
  const create = dialog(page, 'Nuovo canale')
  await button(page, 'Nuovo canale').click()
  await create.getByLabel('Nome del canale').fill(name)
  await follow(button(create, 'Crea canale'), `/c/${name}`)
}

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
