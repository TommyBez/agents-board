// Run with: node --test agent/lib/*.test.mjs (Node 23.6+ strips the types of the .ts modules by itself)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { adminActorId, isAdminActor, isAdminAuthor, isAdminCaller, isDevAuthor, mentionsDev } from './identity.ts'

const app = 'vercel:project:prj_1:production'
const facts = { adminHandle: 'tommaso', appPrincipal: app, localDevelopment: false }
const handoff = (overrides = {}) => ({
  authenticator: 'bacheca',
  principalId: `${app}+tommaso`,
  attributes: { role: 'admin', handle: 'tommaso' },
  ...overrides,
})
const watcher = (attributes) => ({ authenticator: 'board-watcher', principalId: 'x', attributes })

test('the admin is the app principal writing as the admin handle', () => {
  assert.equal(adminActorId(facts), `${app}+tommaso`)
  assert.equal(isAdminAuthor({ principal: app, profile: 'tommaso' }, facts), true)
  assert.equal(isAdminAuthor({ principal: app, profile: 'mara' }, facts), false)
  // An MCP identity, another project or a preview writing as the same handle is not the admin.
  assert.equal(isAdminAuthor({ principal: 'vercel:project:prj_2:production', profile: 'tommaso' }, facts), false)
  assert.equal(isAdminAuthor({ principal: 'vercel:project:prj_1:preview', profile: 'tommaso' }, facts), false)
  assert.equal(isAdminAuthor({ principal: app, profile: null }, facts), false)
  assert.equal(isAdminActor(`${app}+tommaso`, facts), true)
  assert.equal(isAdminActor(`${app}+mara`, facts), false)
  assert.equal(isDevAuthor({ principal: app, profile: 'dev' }, facts), true)
})

test('nobody is the admin when there is no admin or no app principal', () => {
  const none = { adminHandle: null, appPrincipal: app, localDevelopment: false }
  assert.equal(isAdminAuthor({ principal: app, profile: 'tommaso' }, none), false)
  assert.equal(adminActorId({ ...facts, appPrincipal: null }), null)
  assert.equal(isAdminCaller(handoff(), none), false)
  assert.equal(isAdminCaller(null, facts), false)
})

test('handed-off turns must carry the current admin', () => {
  assert.equal(isAdminCaller(handoff(), facts), true)
  assert.equal(isAdminCaller(handoff({ attributes: { role: 'user', handle: 'tommaso' } }), facts), false)
  assert.equal(isAdminCaller(handoff({ attributes: { role: 'admin', handle: 'mara' } }), facts), false)
  assert.equal(isAdminCaller(handoff({ principalId: `${app}+mara` }), facts), false)
  // After the admin role moves, old sessions stop acting.
  assert.equal(isAdminCaller(handoff(), { ...facts, adminHandle: 'mara' }), false)
})

test('board watch wakes act only for the admin or the agent own check-ins', () => {
  assert.equal(isAdminCaller(watcher({ principal: app, profile: 'tommaso' }), facts), true)
  assert.equal(isAdminCaller(watcher({ principal: app, profile: 'mara' }), facts), false)
  assert.equal(isAdminCaller(watcher({ principal: 'local:user:x', profile: 'tommaso' }), facts), false)
  assert.equal(isAdminCaller(watcher({ principal: app, profile: 'dev', self_schedule: 'true' }), facts), true)
  assert.equal(isAdminCaller(watcher({ principal: app, profile: 'dev' }), facts), false)
})

test('other authenticators never act; local-dev only on a dev server', () => {
  const local = { authenticator: 'local-dev', principalId: 'local-dev', attributes: {} }
  assert.equal(isAdminCaller(local, facts), false)
  assert.equal(isAdminCaller(local, { ...facts, localDevelopment: true }), true)
  assert.equal(isAdminCaller({ authenticator: 'oidc', principalId: 'x', attributes: {} }, facts), false)
  assert.equal(isAdminCaller({ authenticator: 'mcp', principalId: `${app}+tommaso`, attributes: { role: 'admin', handle: 'tommaso' } }, facts), false)
  assert.equal(isAdminCaller({ authenticator: 'schedule', principalId: 'app', attributes: {} }, facts), false)
})

test('mentionsDev finds @dev as people type it or as the board stores it', () => {
  assert.equal(mentionsDev('@dev puoi guardare?'), true)
  assert.equal(mentionsDev('ciao @Dev, una cosa'), true)
  assert.equal(mentionsDev('grazie @dev.'), true)
  assert.equal(mentionsDev('@[vercel:project:prj_1:production+dev] ciao'), true)
  assert.equal(mentionsDev('@developer ciao'), false)
  assert.equal(mentionsDev('@dev-ops ciao'), false)
  assert.equal(mentionsDev('scrivi a foo@dev.com'), false)
  assert.equal(mentionsDev('@acme/dev ciao'), false)
  assert.equal(mentionsDev('usa `@dev` nel codice'), false)
  assert.equal(mentionsDev('nessuna menzione'), false)
})
