import assert from 'node:assert/strict'
import { test } from 'node:test'

import { devTaskOf } from './tasks.ts'

const app = 'vercel:project:prj_1:production'
const preview = 'vercel:project:prj_1:preview'

test('a task is of Dev when this application reserves it for Dev, whoever wrote its text', () => {
  const task = { owner: app, by: `${app}+tommaso`, for: `${app}+dev` }
  const root = { by: { principal: app, profile: 'tommaso' }, task }
  assert.equal(devTaskOf(root, app), task)
  assert.equal(devTaskOf({ ...root, by: { principal: app, profile: 'mara' } }, app), task)
  assert.equal(devTaskOf({ ...root, task: { ...task, for: `${preview}+dev` } }, app), null)
  assert.equal(devTaskOf({ ...root, task: { ...task, for: `${app}+mara` } }, app), null)
  assert.equal(devTaskOf({ ...root, task: { ...task, for: null } }, app), null)
  assert.equal(devTaskOf({ ...root, task: null }, app), null)
})
