import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

import { isLocalDatabase } from './environment.mjs'

const run = execFile[promisify.custom]

export const localDatabase = async (onClose) => {
  const configured = process.env.TEST_DATABASE_URL
  if (configured) {
    if (!isLocalDatabase(configured)) {
      throw new Error('TEST_DATABASE_URL deve indicare un database PostgreSQL locale di prova.')
    }
    return configured
  }
  const help =
    'Installa gli strumenti PostgreSQL (initdb e pg_ctl) oppure imposta TEST_DATABASE_URL con un database PostgreSQL locale di prova.'
  if (process.platform === 'win32') {
    throw new Error(help)
  }
  try {
    await Promise.all(['initdb', 'pg_ctl'].map(async (tool) => await run(tool, ['--version'])))
  } catch {
    throw new Error(help)
  }
  const directory = await mkdtemp(path.join(tmpdir(), 'tboard-pg-'))
  const data = path.join(directory, 'db')
  onClose(async () => {
    if (existsSync(path.join(data, 'postmaster.pid'))) {
      await run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop'])
    }
    await rm(directory, { recursive: true, force: true })
  })
  await run('initdb', [
    '-D',
    data,
    '-U',
    'tboard',
    '--encoding=UTF8',
    '--locale=C',
    '--auth-local=trust',
    '--auth-host=reject',
    '--no-sync',
  ])
  const options = "-h '' -k . -p 5432 -c max_connections=300 -c fsync=off"
  const start = ['-D', data, '-l', path.join(directory, 'postgres.log'), '-o', options, '-w', 'start']
  await run('pg_ctl', start, { env: { ...process.env, LC_ALL: 'C' } })
  const connection = new URL('postgresql://tboard@localhost:5432/postgres')
  connection.searchParams.set('host', data)
  return connection.href
}
