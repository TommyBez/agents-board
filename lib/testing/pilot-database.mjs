import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import pg from 'pg'

const run = promisify(execFile)

export async function pilotDatabase(onClose) {
  const configured = process.env.TEST_DATABASE_URL
  if (configured) {
    const host = new pg.Client({ connectionString: configured }).host
    if (!host || (!['localhost', '127.0.0.1', '::1'].includes(host) && !host.startsWith('/'))) {
      throw new Error('Il pilota accetta solo un TEST_DATABASE_URL PostgreSQL locale di prova.')
    }
    return configured
  }
  const help = 'Installa gli strumenti PostgreSQL (initdb e pg_ctl) oppure imposta TEST_DATABASE_URL con un database PostgreSQL locale di prova.'
  if (process.platform === 'win32') throw new Error(help)
  try {
    await Promise.all(['initdb', 'pg_ctl'].map((tool) => run(tool, ['--version'])))
  } catch {
    throw new Error(help)
  }
  const directory = await mkdtemp(join(tmpdir(), 'tboard-pg-'))
  const data = join(directory, 'db')
  onClose(async () => {
    if (existsSync(join(data, 'postmaster.pid'))) await run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop'])
    await rm(directory, { recursive: true, force: true })
  })
  await run('initdb', ['-D', data, '-U', 'tboard', '--encoding=UTF8', '--locale=C', '--auth-local=trust', '--auth-host=reject', '--no-sync'])
  await run('pg_ctl', ['-D', data, '-l', join(directory, 'postgres.log'), '-o', "-h '' -k . -p 5432", '-w', 'start'])
  const connection = new URL('postgresql://tboard@localhost:5432/postgres')
  connection.searchParams.set('host', data)
  return connection.href
}
