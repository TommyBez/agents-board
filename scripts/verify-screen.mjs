import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'

import { instant } from '@next/playwright'

import { closeAll } from '../lib/testing/cleanup.mjs'
import { testDatabase } from '../lib/testing/database.mjs'
import { localDatabase } from '../lib/testing/local-database.mjs'
import { buildWebApp } from '../lib/testing/web/build.mjs'
import { openWorkspace } from '../lib/testing/web/workspace.mjs'
import { screens } from './screens.mjs'

const USAGE = 'pnpm verify:screen <scenario | --list> [--mode=dev|prod] [--out=<dir>] [--trace] [--video] [--route=<path>]'
const VIEWPORTS = { desktop: { width: 1440, height: 940 }, mobile: { width: 390, height: 844 } }
const SKELETON = 'output[aria-label^="Caricamento"], .bg-foreground\\/8.animate-pulse'
const OUTPUT = /^(?:desktop-1440\.png|mobile-390\.png|summary\.json|trace(?:-\d+)?\.zip|video\.webm|page@.+\.webm)$/u
const FAILURE_PAGES =
  /^(?:Pagina non disponibile|Connessione interrotta|Questa pagina non è disponibile\.|Il canale non è più disponibile\.|Qualcosa non ha funzionato\.)$/u

const scenarioList = () =>
  Object.entries(screens)
    .map(([name, { shows }]) => `  ${name.padEnd(16)} ${shows}`)
    .join('\n')

const readCommand = () => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      list: { type: 'boolean', default: false },
      mode: { type: 'string', default: 'dev' },
      out: { type: 'string' },
      route: { type: 'string' },
      trace: { type: 'boolean', default: false },
      video: { type: 'boolean', default: false },
    },
  })
  const [scenario, ...extra] = positionals
  if (values.list) {
    return { list: true }
  }
  if (!Object.hasOwn(screens, scenario ?? '')) {
    throw new Error(`${scenario ? `Unknown scenario: ${scenario}` : 'Missing scenario'}\n${scenarioList()}`)
  }
  if (extra.length || !['dev', 'prod'].includes(values.mode)) {
    throw new Error('Pass one scenario and --mode=dev or --mode=prod.')
  }
  return { ...values, scenario, out: path.resolve(values.out ?? path.join('.verify', scenario)) }
}

const shown = (page, selector) => page.locator(selector).filter({ visible: true }).first()

const settle = async (page, { route, ready }) => {
  await Promise.all(ready.map(async (selector) => await shown(page, selector).waitFor()))
  await shown(page, SKELETON).waitFor({ state: 'hidden' })
  const landed = new URL(page.url())
  if (landed.pathname !== new URL(route, landed).pathname) {
    throw new Error(`${route} redirected to ${landed.pathname}`)
  }
  const [failure] = await page.locator('main').getByText(FAILURE_PAGES).allTextContents()
  if (failure) {
    throw new Error(`${route} shows "${failure}"`)
  }
}

const visit = async (page, name, { route, act, ready, production, origin, out }) => {
  const viewport = VIEWPORTS[name]
  await page.setViewportSize(viewport)
  const open = async () => {
    await page.goto(route)
    await shown(page, 'main').waitFor()
  }
  const problems = []
  try {
    await (production ? instant(page, open, { baseURL: origin }) : open())
    await act?.(page)
    await settle(page, { route, ready })
  } catch (error) {
    problems.push(`${name}: ${error.message}`)
  }
  await page.evaluate(async () => {
    await document.fonts.ready
  })
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  await page.screenshot({ path: path.join(out, `${name}-${viewport.width}.png`), animations: 'disabled', fullPage: true })
  return { overflow, problems }
}

const clearOutput = async (out) => {
  await mkdir(out, { recursive: true })
  const files = await readdir(out)
  await Promise.all(
    files
      .filter((file) => OUTPUT.test(file))
      .map(async (file) => {
        await rm(path.join(out, file))
      })
  )
}

const capture = async ({ app, db, command, report }) => {
  const { seed, act, ready } = screens[command.scenario]
  const seeded = await seed({ app, db })
  const { route = seeded.route, out } = command
  report.url = app.origin + route
  const page = await app.openPage({
    storageState: await seeded.page.context().storageState(),
    ...(command.video && { recordVideo: { dir: out } }),
  })
  const shownAs = command.route ? { ready: [] } : { act, ready }
  const target = { route, out, origin: app.origin, production: command.mode === 'prod', ...shownAs }
  const desktop = await visit(page, 'desktop', target)
  const mobile = await visit(page, 'mobile', target)
  report.url = page.url()
  report.overflow = { desktop: desktop.overflow, mobile: mobile.overflow }
  report.problems.push(...desktop.problems, ...mobile.problems)
}

const holds = ({ overflow, pageErrors, httpErrors, nextInsights, problems }) =>
  overflow?.desktop === 0 && overflow.mobile === 0 && [pageErrors, httpErrors, nextInsights, problems].every((list) => list.length === 0)

const verify = async (command) => {
  const started = performance.now()
  const production = command.mode === 'prod'
  const { scenario, mode, out } = command
  const report = { scenario, mode, url: null, overflow: null, pageErrors: [], httpErrors: [], nextInsights: [], problems: [] }
  const resources = []
  const onClose = (close) => {
    resources.push(close)
  }
  const signal = Promise.withResolvers()
  for (const name of ['SIGINT', 'SIGTERM']) {
    process.on(name, () => {
      signal.resolve(name)
    })
  }
  const interruption = async () => {
    report.problems.push(`Interrupted by ${await signal.promise}`)
  }
  const run = async () => {
    await clearOutput(out)
    if (production) {
      await buildWebApp()
    }
    process.env.TEST_DATABASE_URL = await localDatabase(onClose)
    const { db, url } = await testDatabase({ onClose })
    const app = await openWorkspace({
      db,
      databaseUrl: url,
      members: screens[scenario].members,
      production,
      debug: false,
      onClose,
      report: (error) => {
        report.httpErrors.push(error)
      },
      trace: { dir: out, name: 'trace', keep: () => command.trace === true || !holds(report) },
      callerHandlesSignals: true,
    })
    report.pageErrors = app.errors
    await Promise.race([interruption(), capture({ app, db, command, report })])
    report.nextInsights = app.insights()
  }
  try {
    await run()
  } catch (error) {
    report.problems.push(error.message)
  }
  const failures = await closeAll(resources)
  report.problems.push(...failures.map((error) => `Cleanup: ${error.message}`))
  const files = await readdir(out)
  const recording = files.find((file) => file.startsWith('page@'))
  if (recording) {
    await rename(path.join(out, recording), path.join(out, 'video.webm'))
  }
  const summary = { ...report, durationMs: Math.round(performance.now() - started) }
  await writeFile(path.join(out, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`)
  console.log(JSON.stringify(summary, null, 2))
  console.log(out)
  return holds(report) ? 0 : 1
}

const main = async () => {
  let command
  try {
    command = readCommand()
  } catch (error) {
    console.error(`${error.message}\n\n${USAGE}`)
    return 1
  }
  if (command.list) {
    console.log(scenarioList())
    return 0
  }
  return await verify(command)
}

process.exit(await main())
