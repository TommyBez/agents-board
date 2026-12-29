import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'

import { closeAll } from '../lib/testing/cleanup.mjs'
import { serveBoard } from '../lib/testing/serve.mjs'

const next = createRequire(import.meta.url).resolve('next/dist/bin/next')

export const runNext = async (command, args, env) => {
  const cleanup = []
  try {
    const port = Number(env.PORT ?? 3000)
    const boardUrl =
      env.BOARD_URL || env.VERCEL ? (env.BOARD_URL ?? '') : await serveBoard('.board/shared', port, { env, cleanup, debug: true })
    const server = spawn(process.execPath, [next, command, ...args], {
      env: { ...env, BOARD_URL: boardUrl },
      stdio: 'inherit',
    })
    for (const signal of ['SIGINT', 'SIGTERM']) {
      process.once(signal, () => {
        server.kill(signal)
      })
    }
    const [code] = await once(server, 'exit')
    process.exitCode = code ?? 1
  } finally {
    await closeAll(cleanup)
  }
}
