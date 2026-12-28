import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isProfileAuthor } from './connection.ts'

const app = 'vercel:project:prj_1:production'
const preview = 'vercel:project:prj_1:preview'

test('the author of a message must match the profile and the deployment', () => {
  const author = { principal: app, profile: 'mara' }
  assert.equal(isProfileAuthor(author, app, 'mara'), true)
  assert.equal(isProfileAuthor({ ...author, profile: 'luca' }, app, 'mara'), false)
  assert.equal(isProfileAuthor({ ...author, profile: null }, app, 'mara'), false)
  assert.equal(isProfileAuthor({ ...author, principal: preview }, app, 'mara'), false)
  assert.equal(isProfileAuthor(author, app, null), false)
})
