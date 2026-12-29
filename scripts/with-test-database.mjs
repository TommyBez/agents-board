import { spawn } from 'node:child_process'
import { once } from 'node:events'

import { localDatabase } from '../lib/testing/local-database.mjs'
import { testShard } from '../lib/testing/shards.mjs'

const waitForTheTests = () => {
  process.exitCode = 130
}
process.on('SIGINT', waitForTheTests)
let stopDatabase
try {
  const url = await localDatabase((stop) => {
    stopDatabase = stop
  })
  const args = process.argv.slice(2)
  const { TEST_SHARD } = process.env
  const tests = spawn(process.execPath, TEST_SHARD ? testShard(args, TEST_SHARD) : args, {
    stdio: 'inherit',
    env: { ...process.env, TEST_DATABASE_URL: url },
  })
  process.on('SIGTERM', () => {
    tests.kill('SIGTERM')
  })
  const [code] = await once(tests, 'exit')
  process.exitCode = code ?? 1
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  await stopDatabase?.()
}
