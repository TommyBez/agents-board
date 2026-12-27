import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

import { INTERNAL } from '../spaces/identity.ts'
import { authorizedRpc } from '../testing/mcp.mjs'
import { connectIn, createPilot } from '../testing/spaces.mjs'
import { createMember, grantAccess, testWorkspace } from '../testing/workspace.mjs'

const { db } = await testWorkspace({ channels: ['general'], sharedBoard: true })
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

const offered = async (token) => {
  const rpc = await authorizedRpc(token, mcpHandler)
  const { tools } = await rpc('tools/list')
  return tools
}

const toolNames = async (token) => {
  const tools = await offered(token)
  return tools.map(({ name }) => name)
}

const prompted = async (token) => {
  const rpc = await authorizedRpc(token, mcpHandler)
  const { prompts } = await rpc('prompts/list')
  return await Promise.all(prompts.map(async ({ name }) => await rpc('prompts/get', { name, arguments: { id: '42' } })))
}

const names = (text, tools) => tools.filter((name) => new RegExp(`\\b${name}\\b`, 'u').test(text))

test('the same tools, inputs and instructions in Interno and in a client space, for a team person and for a client', async () => {
  const { space, customer, studio } = await createPilot(db, 'Aurora', 'giorgio', 'elena')
  const interno = await grantAccess(db, await createMember(db, 'staff'), 'client-staff', INTERNAL)
  const { token: team } = await connectIn(db, space, studio, 'reviewer')
  const { token: client } = await connectIn(db, space, customer, 'writer')
  const [reference, ...others] = await Array.fromAsync([interno, team, client], async (token) => {
    const instructions = await initialized(token)
    assert.equal(await discovered(token), instructions)
    return { instructions, tools: await offered(token), prompts: await prompted(token) }
  })
  for (const other of others) {
    assert.deepEqual(other, reference)
  }
  const { inputSchema } = reference.tools.find(({ name }) => name === 'create_task')
  assert.deepEqual(inputSchema.required ?? [], [])
  assert.ok(inputSchema.properties.expectedResult)
})

test('a read-only connection sees every tool, and its instructions name only the ones it can call', async () => {
  const writer = await grantAccess(db, await createMember(db, 'penna'), 'client-penna', INTERNAL)
  const reader = await grantAccess(db, await createMember(db, 'occhi'), 'client-occhi', INTERNAL, ['board:read'])
  const tools = await offered(reader)
  assert.deepEqual(tools, await offered(writer))
  const instructions = await initialized(reader)
  assert.equal(await discovered(reader), instructions)
  assert.match(instructions, /This is a read-only connection/u)
  const callable = new Set(tools.filter(({ name, annotations }) => annotations.readOnlyHint === true || name === 'confirm_receipt'))
  const written = tools.filter((tool) => !callable.has(tool)).map(({ name }) => name)
  assert.ok(written.includes('update_inbox'))
  assert.deepEqual(
    names(
      instructions,
      written.filter((name) => name.includes('_'))
    ),
    []
  )
})

test('the README lists the whole catalog, where no tool invites, removes a person, archives a channel or answers a decision', async () => {
  const readme = await readFile(new URL('../../README.md', import.meta.url), 'utf-8')
  const [, table] = readme.split('| Area | Tools |')
  const [catalog, rest] = table.split('\n\n')
  const listed = [...catalog.matchAll(/`(?<name>\w+)`/gu)].map(({ groups }) => groups.name)
  const tools = await toolNames(await grantAccess(db, await createMember(db, 'redazione'), 'client-redazione', INTERNAL))
  assert.deepEqual(tools.toSorted(), listed.toSorted())
  assert.equal(rest, 'No tool invites or removes a person, archives a channel or answers a formal decision: people do it in T-Board.')
})
