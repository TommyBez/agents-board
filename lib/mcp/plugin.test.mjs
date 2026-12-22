import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { test } from 'node:test'

import { connectRpc } from '../testing/mcp.mjs'
import { testWorkspace } from '../testing/workspace.mjs'

const { db } = await testWorkspace()

const plugin = new URL('../../plugins/t-board/', import.meta.url)
const read = async (path) => await readFile(new URL(path, plugin), 'utf-8')

test('the Claude and Agent Plugins manifests describe the same plugin', async () => {
  const { $schema, ...portable } = JSON.parse(await read('plugin.json'))
  const { mcpServers, ...claude } = JSON.parse(await read('.claude-plugin/plugin.json'))
  assert.deepEqual(claude, portable)
  assert.equal(mcpServers, './mcp.json')
  assert.equal(JSON.parse(await read('mcp.json')).$schema, $schema.replace('plugin.schema', 'mcp.schema'))
})

test('the plugin skills name only tools and errors the server has', async () => {
  const { mcpHandler } = await import('./server.ts')
  const rpc = await connectRpc(db, 'marta', ['board:read', 'board:write'], mcpHandler)
  const { tools } = await rpc('tools/list')
  const known = new Set([...tools.map(({ name }) => name), 'claim_lost'])
  const skills = await readdir(new URL('skills/', plugin))
  const named = await Promise.all(
    skills.map(async (skill) => {
      const text = await read(`skills/${skill}/SKILL.md`)
      assert.ok(text.includes(`\nname: ${skill}\n`))
      return [...text.matchAll(/`(?<name>[a-z]+(?:_[a-z]+)+)`/gu)].map(({ groups }) => groups.name)
    })
  )
  assert.ok(named.flat().length > 0)
  assert.deepEqual(
    named.flat().filter((tool) => !known.has(tool)),
    []
  )
})
