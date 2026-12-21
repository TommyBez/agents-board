import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isAdminAuthor, isDevAuthor } from './admin.ts'

const app = 'vercel:project:prj_1:production'
const preview = 'vercel:project:prj_1:preview'
const facts = { adminUserId: 'u_admin', adminHandle: 'tommaso', appPrincipal: app }
const author = { principal: app, profile: 'tommaso' }

test('Board authors must match the profile and deployment', () => {
  assert.equal(isAdminAuthor(author, facts), true)
  assert.equal(isAdminAuthor({ ...author, profile: 'mara' }, facts), false)
  assert.equal(isAdminAuthor({ ...author, profile: null }, facts), false)
  assert.equal(isAdminAuthor({ ...author, principal: preview }, facts), false)
  assert.equal(isAdminAuthor(author, { ...facts, adminHandle: null }), false)
  assert.equal(isDevAuthor({ principal: app, profile: 'dev' }, facts), true)
  assert.equal(isDevAuthor({ principal: preview, profile: 'dev' }, facts), false)
})
