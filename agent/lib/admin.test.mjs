import assert from 'node:assert/strict'
import { test } from 'node:test'

import { roleOf } from './admin.ts'

const app = 'vercel:project:prj_1:production'
const preview = 'vercel:project:prj_1:preview'
const facts = { adminUserId: 'u_admin', adminHandle: 'tommaso', appPrincipal: app }
const author = { principal: app, profile: 'tommaso' }

test('Board authors must match the profile and deployment', () => {
  assert.equal(roleOf(author, facts), 'administrator')
  assert.equal(roleOf({ ...author, profile: 'mara' }, facts), 'other')
  assert.equal(roleOf({ ...author, profile: null }, facts), 'other')
  assert.equal(roleOf({ ...author, principal: preview }, facts), 'other')
  assert.equal(roleOf(author, { ...facts, adminHandle: 'mara' }), 'other')
  assert.equal(roleOf({ principal: app, profile: 'dev' }, facts), 'dev')
  assert.equal(roleOf({ principal: preview, profile: 'dev' }, facts), 'other')
})
