import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { createConnection } from 'node:net'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

import { openPort } from './local-port.mjs'

const require = createRequire(import.meta.url)
const host = '127.0.0.1'

const running = (server) => server.exitCode === null && server.signalCode === null

const accepts = async (port) => {
  const socket = createConnection({ port, host })
  try {
    await once(socket, 'connect')
    return true
  } catch {
    return false
  } finally {
    socket.destroy()
  }
}

const waitForServer = async (server, ready, deadline) => {
  if (Date.now() >= deadline || !running(server)) {
    return false
  }
  if (await ready()) {
    return true
  }
  await delay(100)
  return await waitForServer(server, ready, deadline)
}

const openPortExcept = async (taken) => {
  const port = await openPort()
  return port === taken ? openPortExcept(taken) : port
}

export const serve = async (pkg, name, args, port, { env, debug, cleanup, output, ready = async () => await accepts(port) }) => {
  const manifest = require.resolve(`${pkg}/package.json`)
  const bin = path.join(path.dirname(manifest), require(manifest).bin[name])
  const inherited = debug ? 'inherit' : 'ignore'
  const server = spawn(process.execPath, [bin, ...args, '--port', String(port)], {
    env,
    stdio: output ? ['ignore', 'pipe', 'pipe'] : inherited,
  })
  for (const stream of output ? [server.stdout, server.stderr] : []) {
    stream.setEncoding('utf-8')
    stream.on('data', (chunk) => {
      output.push(chunk)
      if (debug) {
        process.stderr.write(chunk)
      }
    })
  }
  cleanup.push(async () => {
    if (!running(server)) {
      return
    }
    const exited = once(server, 'exit', { signal: AbortSignal.timeout(8000) })
    server.kill('SIGTERM')
    try {
      await exited
    } catch {
      if (running(server)) {
        server.kill('SIGKILL')
      }
    }
  })
  if (!(await waitForServer(server, ready, Date.now() + 30_000))) {
    throw new Error(`${name} failed to start. Check for an existing dev server and the local build.`)
  }
}

export const serveBoard = async (dir, port, options) => {
  const vbPort = await openPortExcept(port)
  const url = `http://${host}:${vbPort}/api/board`
  const output = []
  await serve('@vercel/board', 'vb', ['serve', '--dir', dir, '--no-open', '--no-inspect'], vbPort, {
    ...options,
    output,
    ready: () => output.join('').includes(`BOARD_URL=${url}`),
  })
  return url
}
