import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { text } from 'node:stream/consumers'

const next = createRequire(import.meta.url).resolve('next/dist/bin/next')

const { TEST_WEB_DEV, TEST_WEB_SKIP_BUILD } = process.env

export const buildWebApp = async () => {
  const build = spawn(process.execPath, [next, 'build'], {
    env: { ...process.env, EXPOSE_TESTING_API: '1', NEXT_TELEMETRY_DISABLED: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const [stdout, stderr, [code]] = await Promise.all([text(build.stdout), text(build.stderr), once(build, 'exit')])
  if (code !== 0) {
    throw new Error(`next build failed:\n${stdout}${stderr}`)
  }
}

export const globalSetup = async () => {
  if (TEST_WEB_DEV !== '1' && TEST_WEB_SKIP_BUILD !== '1') {
    await buildWebApp()
  }
}
