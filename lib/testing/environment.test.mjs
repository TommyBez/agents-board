import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { test } from 'node:test'
import { promisify } from 'node:util'

const run = execFile[promisify.custom]

test('local development refuses a remote Board before starting the OTP inbox', async () => {
  await assert.rejects(
    run(process.execPath, ['scripts/dev.mjs'], {
      env: { ...process.env, BOARD_URL: 'https://board.example.test/api/board' },
      timeout: 10_000,
    }),
    { code: 1, stderr: /local BOARD_URL/u }
  )
})
