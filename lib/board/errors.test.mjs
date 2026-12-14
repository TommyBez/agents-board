import assert from 'node:assert/strict'
import { test } from 'node:test'
import { asBoardError } from './errors.ts'

class BoardErrorFromAnotherCopyOfTheSdk extends Error {
  name = 'BoardError'
  code = 'not_found'
}

test('a BoardError from another loaded copy of @vercel/board is still a BoardError', () => {
  assert.equal(asBoardError(new BoardErrorFromAnotherCopyOfTheSdk('gone'))?.code, 'not_found')
})
