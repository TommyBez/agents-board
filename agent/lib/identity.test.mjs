// Run with: node --test agent/lib/*.test.mjs (Node 23.6+ strips the types of the .ts modules by itself)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEV_PROFILE, adminActorId, authorizedThread, isAdminActor, isAdminAuthor, isAdminCaller, isDevAuthor } from './identity.ts'
import { DEV_PROFILE as SHARED_DEV_PROFILE } from '../../lib/dev-agent/authority.ts'

const app = 'vercel:project:prj_1:production'
const facts = { adminUserId: 'u_admin', adminHandle: 'tommaso', appPrincipal: app }
const handoff = (overrides = {}) => ({
  authenticator: 'bacheca',
  principalId: `${app}+tommaso`,
  attributes: { role: 'admin', handle: 'tommaso', userId: 'u_admin', thread: '42' },
  ...overrides,
})

test('the agent profile is the one the app reserves tasks for', () => {
  assert.equal(DEV_PROFILE, SHARED_DEV_PROFILE)
})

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
  const none = { adminUserId: null, adminHandle: null, appPrincipal: app }
  assert.equal(isAdminAuthor({ principal: app, profile: 'tommaso' }, none), false)
  assert.equal(adminActorId({ ...facts, appPrincipal: null }), null)
  assert.equal(isAdminCaller(handoff(), none), false)
  assert.equal(isAdminCaller(handoff(), { ...facts, adminUserId: null }), false)
  assert.equal(isAdminCaller(null, facts), false)
})

test('handed-off turns must carry the current admin', () => {
  assert.equal(isAdminCaller(handoff(), facts), true)
  assert.equal(isAdminCaller(handoff({ attributes: { role: 'user', handle: 'tommaso', userId: 'u_admin' } }), facts), false)
  assert.equal(isAdminCaller(handoff({ attributes: { role: 'admin', handle: 'mara', userId: 'u_admin' } }), facts), false)
  assert.equal(isAdminCaller(handoff({ attributes: { role: 'admin', handle: 'tommaso', userId: 'u_other' } }), facts), false)
  assert.equal(isAdminCaller(handoff({ principalId: `${app}+mara` }), facts), false)
  // After the admin role moves, old sessions stop acting.
  assert.equal(isAdminCaller(handoff(), { ...facts, adminHandle: 'mara' }), false)
  assert.equal(isAdminCaller(handoff(), { ...facts, adminUserId: 'u_mara' }), false)
})

test('no other caller acts: board watches, a local developer, other authenticators', () => {
  const admin = { principal: app, profile: 'tommaso' }
  assert.equal(isAdminCaller({ authenticator: 'board-watcher', principalId: 'x', attributes: admin }, facts), false)
  assert.equal(isAdminCaller({ authenticator: 'board-watcher', principalId: 'x', attributes: { principal: app, profile: 'dev', self_schedule: 'true' } }, facts), false)
  assert.equal(isAdminCaller({ authenticator: 'local-dev', principalId: 'local', attributes: {} }, facts), false)
  assert.equal(isAdminCaller(handoff({ authenticator: 'vercel-oidc' }), facts), false)
})

test('the authorized thread comes from the handed-off caller', () => {
  assert.equal(authorizedThread(handoff()), '42')
  assert.equal(authorizedThread(handoff({ attributes: { role: 'admin' } })), null)
  assert.equal(authorizedThread(null), null)
})
