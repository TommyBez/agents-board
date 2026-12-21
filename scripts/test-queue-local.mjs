import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { watch } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { localDatabase } from '../lib/testing/local-database.mjs'
import { openPort } from '../lib/testing/local-port.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const require = createRequire(import.meta.url)
const scratch = await mkdtemp(path.join(tmpdir(), 'tboard-queues-'))
const directory = path.join(scratch, 'project')
const route = 'app/api/queues/space-reminder/route.ts'
let stopDatabase
try {
  const database = await localDatabase((stop) => {
    stopDatabase = stop
  })
  const { functions } = JSON.parse(await readFile(path.join(root, 'vercel.json'), 'utf-8'))
  await mkdir(path.dirname(path.join(directory, route)), { recursive: true })
  await copyFile(path.join(root, route), path.join(directory, route))
  await mkdir(path.join(directory, 'node_modules'))
  await Promise.all(
    ['next', 'react', 'react-dom'].map(async (pkg) => {
      await symlink(path.dirname(require.resolve(`${pkg}/package.json`)), path.join(directory, 'node_modules', pkg), 'dir')
    })
  )
  await writeFile(
    path.join(directory, 'package.json'),
    JSON.stringify({ private: true, dependencies: { next: require('next/package.json').version } })
  )
  await writeFile(
    path.join(directory, 'vercel.json'),
    JSON.stringify({
      framework: 'nextjs',
      functions: { [route]: functions[route] },
      devCommand:
        'cd "$TBOARD_SOURCE" && node --import tsx --import ./lib/testing/server-only.mjs --test tests/queues/reminder.mjs && touch "$TBOARD_QUEUE_TEST/passed" || touch "$TBOARD_QUEUE_TEST/failed"',
    })
  )
  const completed = Promise.withResolvers()
  const watcher = watch(scratch, (event, name) => {
    if (name === 'passed' || name === 'failed') {
      completed.resolve(name === 'passed')
    }
  })
  const cli = spawn('vercel', ['dev', '--local', '--listen', `127.0.0.1:${await openPort()}`], {
    cwd: directory,
    detached: true,
    stdio: ['ignore', 'inherit', 'inherit'],
    env: {
      PATH: process.env.PATH,
      HOME: scratch,
      VERCEL_TELEMETRY_DISABLED: '1',
      DO_NOT_TRACK: '1',
      NO_UPDATE_NOTIFIER: '1',
      TBOARD_SOURCE: root,
      TEST_DATABASE_URL: database,
      TBOARD_QUEUE_TEST: scratch,
    },
  })
  const exited = once(cli, 'exit')
  const stop = () => {
    completed.resolve(false)
  }
  const timer = setTimeout(stop, 90_000)
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  try {
    const success = await Promise.race([completed.promise, exited.then(() => false)])
    if (!success) {
      throw new Error('Il collaudo locale delle code non è riuscito.')
    }
  } finally {
    clearTimeout(timer)
    watcher.close()
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
    if (cli.pid && cli.exitCode === null && cli.signalCode === null) {
      process.kill(-cli.pid, 'SIGINT')
      await exited
    }
  }
} finally {
  await stopDatabase?.()
  await rm(scratch, { force: true, recursive: true })
}
