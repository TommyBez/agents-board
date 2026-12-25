import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from '../spaces/identity.ts'
import { MAX_DECISION_TEXT } from '../spaces/limits.ts'
import { authorizedRpc, connectAgent, refused } from '../testing/mcp.mjs'
import { connectIn, createPilot } from '../testing/spaces.mjs'
import { createMember, grantAccess, testWorkspace } from '../testing/workspace.mjs'

const { db, stateOf } = await testWorkspace({ channels: ['general'], sharedBoard: true })
const { listIdentitiesOf } = await import('./identity.ts')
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

const promptsOf = async (token) => {
  const rpc = await authorizedRpc(token, mcpHandler)
  const { prompts } = await rpc('prompts/list')
  return await Array.fromAsync(prompts, async ({ name }) => {
    const { messages } = await rpc('prompts/get', { name, arguments: { id: '42' } })
    return messages[0].content.text
  })
}

const toolsOf = async (token) => {
  const rpc = await authorizedRpc(token, mcpHandler)
  const { tools } = await rpc('tools/list')
  return new Map(tools.map(({ name, inputSchema }) => [name, inputSchema]))
}

const invalid = async (answer) => await refused(answer, 'invalid_request')

test('each audience is offered the tools it can call, and its instructions and prompts name no other one', async () => {
  const { space, customer, studio } = await createPilot(db, 'Aurora', 'giorgio', 'elena')
  const staff = await grantAccess(db, await createMember(db, 'staff'), 'client-staff', INTERNAL)
  const client = await connectIn(db, space, customer, 'writer')
  const reviewer = await connectIn(db, space, studio, 'reviewer')
  const reader = await connectIn(db, space, customer, 'reader', ['board:read'])
  const every = await toolsOf(staff)
  const compound = [...every.keys()].filter((name) => name.includes('_'))
  const seen = await Array.fromAsync([staff, client.token, reviewer.token, reader.token], async (token) => {
    const instructions = await discovered(token)
    assert.equal(instructions, await initialized(token), token.clientId)
    const offered = await toolsOf(token)
    for (const text of [instructions, ...(await promptsOf(token))]) {
      const named = compound.filter((name) => text.includes(name))
      assert.ok(named.length, token.clientId)
      assert.ok(new Set(named).isSubsetOf(offered), `${token.clientId}: ${named.join(', ')}`)
    }
    return instructions
  })
  assert.equal(new Set(seen).size, 4)
  const [toClient, ...toOthers] = await Array.fromAsync([client, reviewer, reader], async ({ token, me }) => {
    const offered = await toolsOf(token)
    assert.equal(offered.size, me.space.tools.length)
    assert.deepEqual(new Set(offered.keys()), new Set(me.space.tools))
    assert.ok(offered.size < every.size, token.clientId)
    return offered
  })
  assert.ok(toOthers.every((offered) => !offered.has('create_task')))
  const { properties, required } = toClient.get('create_task')
  const mandatory = ['channel', 'text', 'expectedResult', 'assignTo', 'idempotencyKey']
  assert.ok(new Set(mandatory).isSubsetOf(new Set(required)), required.join(', '))
  for (const key of ['needs', 'thread', 'claim']) {
    assert.ok(every.get('create_task').properties[key], key)
    assert.equal(properties[key], undefined, key)
  }
  const { properties: block } = every.get('block_task')
  assert.ok(['consequence', 'resourceOwner', 'replaces'].every((key) => !(key in block)))
})

test('listing the tools of a shared space does not create an agent profile', async () => {
  const { space, customer } = await createPilot(db, 'Vega', 'sofia', 'irene')
  const offered = await toolsOf(await grantAccess(db, customer.userId, 'vega-client', space.id))
  assert.ok(offered.size)
  assert.deepEqual(await listIdentitiesOf(customer.userId), [])
})

test('a shared space names the inputs it hides, misses or narrows, writes nothing and leaves Interno with its own', async () => {
  const { space, customer, studio, path } = await createPilot(db, 'Boreale', 'roberto', 'alice')
  const client = await connectIn(db, space, customer, 'mittente')
  const worker = await connectIn(db, space, studio, 'esecutore')
  const assignment = {
    channel: path,
    text: 'Rivedi il testo',
    expectedResult: 'Tre note',
    assignTo: worker.handle,
    idempotencyKey: 'prima-nota',
  }
  const { idempotencyKey: _, ...unkeyed } = assignment
  assert.match(await invalid(client.call('create_task', { ...assignment, needs: ['1'], claim: true })), /needs, claim/u)
  assert.match(await invalid(client.call('create_task', unkeyed)), /idempotencyKey/u)
  assert.match(await invalid(client.call('post_message', { channel: path, text: 'Ciao', idempotencyKey: 'saluto' })), /include to /u)
  const { tasks } = await client.call('list_tasks', { channel: path })
  assert.deepEqual(tasks, [])

  const { task } = await client.call('create_task', { ...assignment, claim: false })
  const { claim } = await worker.call('claim_task', { id: task.id })
  const question = { id: task.id, epoch: claim.epoch, reason: 'Quale tono?', consequence: 'Cambio il testo.' }
  const long = 'x'.repeat(MAX_DECISION_TEXT + 1)
  assert.match(await invalid(worker.call('block_task', { ...question, reason: long })), /reason/u)
  assert.match(await invalid(worker.call('block_task', { ...question, askOwner: true })), /askOwner/u)
  assert.equal(await stateOf(task.id), 'claimed')
  const { error } = await worker.call('block_task', question)
  assert.equal(error, undefined)

  const staff = await connectAgent(db, 'interna')
  const { task: own } = await staff('create_task', { channel: 'general', text: 'Nota', claim: true })
  await staff('block_task', { id: own.id, reason: long })
  assert.equal(await stateOf(own.id), 'blocked')
})
