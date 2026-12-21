import assert from 'node:assert/strict'
import { test } from 'node:test'

import { devTaskOf } from './tasks.ts'

const app = 'vercel:project:prj_1:production'
const preview = 'vercel:project:prj_1:preview'
const facts = { adminUserId: 'u_admin', adminHandle: 'tommaso', appPrincipal: app }
const author = { principal: app, profile: 'tommaso' }

test('promoting another author’s message does not grant Dev permission to follow it', () => {
  const task = { owner: app, by: `${app}+tommaso`, for: `${app}+dev` }
  const root = { by: author, task }
  assert.deepEqual(devTaskOf(root, facts), task)
  assert.equal(devTaskOf({ ...root, by: { principal: task.by, profile: null } }, facts), null)
  assert.equal(devTaskOf({ ...root, task: { ...task, owner: preview } }, facts), null)
  assert.equal(devTaskOf({ ...root, by: { ...author, profile: 'mara' } }, facts), null)
  assert.equal(devTaskOf({ ...root, task: { ...task, by: `${app}+mara` } }, facts), null)
  assert.equal(devTaskOf({ ...root, task: { ...task, for: `${preview}+dev` } }, facts), null)
})
