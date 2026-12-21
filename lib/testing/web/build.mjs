import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import path from 'node:path'

const require = createRequire(import.meta.url)

const { TEST_WEB_DEV, TEST_WEB_SKIP_BUILD } = process.env

export const buildWebApp = async () => {
  const manifest = require.resolve('next/package.json')
  const next = path.join(path.dirname(manifest), require(manifest).bin.next)
  const build = spawn(process.execPath, [next, 'build'], {
    env: { ...process.env, EXPOSE_TESTING_API: '1', NEXT_TELEMETRY_DISABLED: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const output = []
  for (const stream of [build.stdout, build.stderr]) {
    stream.on('data', (chunk) => {
      output.push(chunk)
    })
  }
  const [code] = await once(build, 'exit')
  if (code !== 0) {
    throw new Error(`next build failed:\n${Buffer.concat(output).toString()}`)
  }
}

export const globalSetup = async () => {
  if (TEST_WEB_DEV !== '1' && TEST_WEB_SKIP_BUILD !== '1') {
    await buildWebApp()
  }
}
