import assert from 'node:assert/strict'
import { test } from 'node:test'

import { dispatchUrl } from './nudge.ts'

Object.assign(process.env, {
  VERCEL: '1',
  VERCEL_URL: 'this-deployment.example.test',
  VERCEL_PROJECT_PRODUCTION_URL: 'production.example.test',
})

test('a tab still served by an old production deployment wakes the Dev that is live now', () => {
  process.env.VERCEL_ENV = 'production'
  assert.equal(dispatchUrl(), 'https://production.example.test/eve/v1/t-board/dispatch')
})

test('a preview wakes its own Dev', () => {
  process.env.VERCEL_ENV = 'preview'
  assert.equal(dispatchUrl(), 'https://this-deployment.example.test/eve/v1/t-board/dispatch')
})
