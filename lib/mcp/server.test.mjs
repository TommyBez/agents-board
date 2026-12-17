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

async function initialized(token) {
  const rpc = await authorizedRpc(token, mcpHandler)
  return (await rpc('initialize', { protocolVersion: '2025-06-18', clientInfo, capabilities: {} })).instructions
}

async function discovered(token) {
  const version = '2026-07-28'
  const rpc = await authorizedRpc(token, mcpHandler, version)
  const _meta = {
    'io.modelcontextprotocol/protocolVersion': version,
    'io.modelcontextprotocol/clientInfo': clientInfo,
    'io.modelcontextprotocol/clientCapabilities': {},
  }
  return (await rpc('server/discover', { _meta })).instructions
}

test('discovery and initialization give each audience the same instructions, naming only tools it can call', async () => {
  const { space, customer, studio } = await createPilot(db, 'Aurora', 'giorgio', 'elena')
  const internal = await grantAccess(db, await createMember(db, 'staff'), 'client-staff', INTERNAL)
  const tokens = {
    internal,
    client: (await connectIn(db, space, customer, 'writer')).token,
    studio: (await connectIn(db, space, studio, 'reviewer')).token,
    reader: (await connectIn(db, space, customer, 'reader', ['board:read'])).token,
  }
  const toolNames = async (token) => (await (await authorizedRpc(token, mcpHandler))('tools/list')).tools.map((tool) => tool.name)
  const everyTool = (await toolNames(internal)).filter((name) => name.includes('_'))
  const seen = new Set()
  for (const [audience, token] of Object.entries(tokens)) {
    const instructions = await discovered(token)
    assert.ok(instructions, audience)
    assert.equal(instructions, await initialized(token), audience)
    seen.add(instructions)
    const callable = await toolNames(token)
    const named = everyTool.filter((name) => instructions.includes(name))
    assert.ok(named.length, audience)
    assert.deepEqual(named.filter((name) => !callable.includes(name)), [], audience)
  }
  assert.equal(seen.size, 4)
})

test('a shared space names the inputs it hides, misses or narrows, writes nothing and leaves Interno with its own', async () => {
  const { space, customer, studio, path } = await createPilot(db, 'Boreale', 'roberto', 'alice')
  const client = await connectIn(db, space, customer, 'mittente')
  const worker = await connectIn(db, space, studio, 'esecutore')
  const refusal = async (call, name, args) => {
    const { error } = await call(name, args)
    assert.equal(error?.code, 'invalid_request', name)
    return error.message
  }
  const assignment = {
    channel: path, text: 'Rivedi il testo', expectedResult: 'Tre note', assignTo: worker.handle, idempotencyKey: 'prima-nota',
  }
  const { idempotencyKey: _, ...unkeyed } = assignment
  assert.match(await refusal(client.call, 'create_task', { ...assignment, needs: ['1'], claim: true }), /needs, claim/)
  assert.match(await refusal(client.call, 'create_task', unkeyed), /idempotencyKey/)
  assert.match(await refusal(client.call, 'post_message', { channel: path, text: 'Ciao', idempotencyKey: 'saluto' }), /include to /)
  assert.deepEqual((await client.call('list_tasks', { channel: path })).tasks, [])

  const { task } = await client.call('create_task', { ...assignment, claim: false })
  const { claim } = await worker.call('claim_task', { id: task.id })
  const question = { id: task.id, epoch: claim.epoch, reason: 'Quale tono?', consequence: 'Cambio il testo.' }
  const long = 'x'.repeat(MAX_DECISION_TEXT + 1)
  assert.match(await refusal(worker.call, 'block_task', { ...question, reason: long }), /reason/)
  assert.match(await refusal(worker.call, 'block_task', { ...question, askOwner: true }), /askOwner/)
  assert.equal((await team.thread(task.id)).message.task.state, 'claimed')
  assert.equal((await worker.call('block_task', question)).error, undefined)

  const staff = await connectAgent(db, 'interna')
  const block = (await staff('unused', {}, 'tools/list')).tools.find((tool) => tool.name === 'block_task')
  assert.deepEqual(['consequence', 'resourceOwner', 'replaces'].filter((key) => key in block.inputSchema.properties), [])
  const { task: own } = await staff('create_task', { channel: 'general', text: 'Nota', claim: true })
  assert.equal((await staff('block_task', { id: own.id, reason: long })).task.task.state, 'blocked')
})
