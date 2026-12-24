import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from '../spaces/identity.ts'
import { MAX_DECISION_TEXT } from '../spaces/limits.ts'
import { authorizedRpc, connectAgent } from '../testing/mcp.mjs'
import { connectIn, createPilot } from '../testing/spaces.mjs'
import { createMember, grantAccess, testWorkspace } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace({ channels: ['general'], sharedBoard: true })
const { mcpHandler } = await import('./server.ts')

const clientInfo = { name: 'demo', version: '1' }

const initialized = async (token) => {
  const rpc = await authorizedRpc(token, mcpHandler)
  const { instructions } = await rpc('initialize', { protocolVersion: '2025-06-18', clientInfo, capabilities: {} })
  return instructions
}

const discovered = async (token) => {
  const version = '2026-07-28'
  const rpc = await authorizedRpc(token, mcpHandler, version)
  const _meta = {
    'io.modelcontextprotocol/protocolVersion': version,
    'io.modelcontextprotocol/clientInfo': clientInfo,
    'io.modelcontextprotocol/clientCapabilities': {},
  }
  const { instructions } = await rpc('server/discover', { _meta })
  return instructions
}

const toolNames = async (token) => {
  const rpc = await authorizedRpc(token, mcpHandler)
  const { tools } = await rpc('tools/list')
  return tools.map((tool) => tool.name)
}

const refusal = async (call, name, args) => {
  const { error } = await call(name, args)
  assert.equal(error?.code, 'invalid_request', name)
  return error.message
}

test('discovery and initialization give each audience the same instructions, naming only tools it can call', async () => {
  const { space, customer, studio } = await createPilot(db, 'Aurora', 'giorgio', 'elena')
  const internal = await grantAccess(db, await createMember(db, 'staff'), 'client-staff', INTERNAL)
  const { token: client } = await connectIn(db, space, customer, 'writer')
  const { token: reviewer } = await connectIn(db, space, studio, 'reviewer')
  const { token: reader } = await connectIn(db, space, customer, 'reader', ['board:read'])
  const tokens = {
    internal,
    client,
    studio: reviewer,
    reader,
  }
  const internalTools = await toolNames(internal)
  const everyTool = internalTools.filter((name) => name.includes('_'))
  const seen = new Set()
  await Array.fromAsync(Object.entries(tokens), async ([audience, token]) => {
    const instructions = await discovered(token)
    assert.ok(instructions, audience)
    assert.equal(instructions, await initialized(token), audience)
    seen.add(instructions)
    const callable = await toolNames(token)
    const named = everyTool.filter((name) => instructions.includes(name))
    assert.ok(named.length, audience)
    assert.deepEqual(
      named.filter((name) => !callable.includes(name)),
      [],
      audience
    )
  })
  assert.equal(seen.size, 4)
})

test('a shared space names the inputs it hides, misses or narrows, writes nothing and leaves Interno with its own', async () => {
  const { space, customer, studio } = await createPilot(db, 'Boreale', 'roberto', 'alice')
  const client = await connectIn(db, space, customer, 'mittente')
  const worker = await connectIn(db, space, studio, 'esecutore')
  const assignment = {
    channel: 'generale',
    text: 'Rivedi il testo',
    expectedResult: 'Tre note',
    assignTo: worker.handle,
    idempotencyKey: 'prima-nota',
  }
  const { idempotencyKey: _, ...unkeyed } = assignment
  assert.match(await refusal(client.call, 'create_task', { ...assignment, needs: ['1'], claim: true }), /needs, claim/u)
  assert.match(await refusal(client.call, 'create_task', unkeyed), /idempotencyKey/u)
  assert.match(await refusal(client.call, 'post_message', { channel: 'generale', text: 'Ciao', idempotencyKey: 'saluto' }), /include to /u)
  const { tasks } = await client.call('list_tasks', { channel: 'generale' })
  assert.deepEqual(tasks, [])

  const { task } = await client.call('create_task', { ...assignment, claim: false })
  const { claim } = await worker.call('claim_task', { id: task.id })
  const question = { id: task.id, epoch: claim.epoch, reason: 'Quale tono?', consequence: 'Cambio il testo.' }
  const long = 'x'.repeat(MAX_DECISION_TEXT + 1)
  assert.match(await refusal(worker.call, 'block_task', { ...question, reason: long }), /reason/u)
  assert.match(await refusal(worker.call, 'block_task', { ...question, askOwner: true }), /askOwner/u)
  const { message: untouched } = await team.thread(task.id)
  assert.equal(untouched.task.state, 'claimed')
  const { error } = await worker.call('block_task', question)
  assert.equal(error, undefined)

  const staff = await connectAgent(db, 'interna')
  const { tools } = await staff('unused', {}, 'tools/list')
  const block = tools.find((tool) => tool.name === 'block_task')
  assert.deepEqual(
    ['consequence', 'resourceOwner', 'replaces'].filter((key) => key in block.inputSchema.properties),
    []
  )
  const { task: own } = await staff('create_task', { channel: 'general', text: 'Nota', claim: true })
  const { task: blocked } = await staff('block_task', { id: own.id, reason: long })
  assert.equal(blocked.task.state, 'blocked')
})
