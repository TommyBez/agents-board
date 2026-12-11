// Run with: node --test lib/dev-agent/authority.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canManageDevTask, devActor, isDevActorId, isDevTask, mentionsDev } from './authority.ts'

const app = 'vercel:project:prj_1:production'

test("Dev's tasks are the ones reserved for its actor, or labelled for it", () => {
  assert.equal(devActor(app), `${app}+dev`)
  assert.equal(isDevActorId(`${app}+dev`), true)
  assert.equal(isDevActorId(`${app}+devops`), false)
  assert.equal(isDevActorId(null), false)
  assert.equal(isDevTask({ task: { for: `${app}+dev` } }), true)
  assert.equal(isDevTask({ labels: { assegnato: 'dev' } }), true)
  assert.equal(isDevTask({ assignee: { handle: 'dev' } }), true)
  assert.equal(isDevTask({ assignee: 'dev' }), true)
  assert.equal(isDevTask({ task: { for: `${app}+mara` }, labels: { assegnato: 'mara' } }), false)
  assert.equal(isDevTask({ task: { for: null } }), false)
  assert.equal(isDevTask(null), false)
})

test('only the administrator manages them', () => {
  assert.equal(canManageDevTask({ isAdmin: true }), true)
  assert.equal(canManageDevTask({ isAdmin: false }), false)
  assert.equal(canManageDevTask(null), false)
  assert.equal(canManageDevTask(undefined), false)
})

test('@dev as typed or as the board settled it, not lookalikes or code', () => {
  assert.equal(mentionsDev('@dev guarda qui'), true)
  assert.equal(mentionsDev('ciao @Dev, puoi?'), true)
  assert.equal(mentionsDev(`ok @[${app}+dev] grazie`), true)
  for (const text of ['@developer', '@dev-ops', 'mail foo@dev', '@x/dev', '`@dev`', '```\n@dev\n```', 'dev']) assert.equal(mentionsDev(text), false, text)
})
