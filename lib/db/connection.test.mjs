import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'

import { Client } from 'pg'

import { verifiedTls } from './connection.ts'

const HOSTED = 'postgresql://user:secret@db.example.com/app?sslmode=require&channel_binding=require'

test('a hosted database keeps certificate checks without the warning that pg logs as an error', async () => {
  const warnings = []
  const collect = (warning) => {
    warnings.push(warning.message)
  }
  process.on('warning', collect)
  const client = new Client({ connectionString: verifiedTls(HOSTED) })
  assert.deepEqual(client.connectionParameters.ssl, {})
  const marker = once(process, 'warning')
  process.emitWarning('marker')
  await marker
  process.off('warning', collect)
  assert.deepEqual(warnings, ['marker'])
})

test('a local database address does not change', () => {
  const local = 'postgresql://postgres@127.0.0.1:5432/test'
  assert.equal(verifiedTls(local), local)
})
