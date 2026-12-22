import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'

import { dispatchUrl } from './nudge.ts'

const DEPLOYMENT = {
  VERCEL: '1',
  VERCEL_URL: 'this-deployment.example.test',
  VERCEL_PROJECT_PRODUCTION_URL: 'production.example.test',
}

const deployedTo = (environment) => {
  Object.assign(process.env, DEPLOYMENT, { VERCEL_ENV: environment })
}

afterEach(() => {
  for (const name of [...Object.keys(DEPLOYMENT), 'VERCEL_ENV']) {
    Reflect.deleteProperty(process.env, name)
  }
})

test('a tab still served by an old production deployment wakes the Dev that is live now', () => {
  deployedTo('production')
  assert.equal(dispatchUrl(), 'https://production.example.test/eve/v1/t-board/dispatch')
})

test('a preview wakes its own Dev', () => {
  deployedTo('preview')
  assert.equal(dispatchUrl(), 'https://this-deployment.example.test/eve/v1/t-board/dispatch')
})
