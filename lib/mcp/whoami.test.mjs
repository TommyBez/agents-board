import assert from 'node:assert/strict'
import { test } from 'node:test'

import { board } from '@vercel/board'

import { BOARD_CACHE } from '../board/connection.ts'
import { connectRpc } from '../testing/mcp.mjs'
import { testWorkspace } from '../testing/workspace.mjs'

const principal = { type: 'project', projectId: 'prj_example', environment: 'production' }
const principalId = 'vercel:project:prj_example:production'
const writes = []

globalThis[BOARD_CACHE] = board({
  name: 'test',
  team: 'team_example',
  async fetch(input, init) {
    const request = new Request(input, init)
    const { pathname, searchParams } = new URL(request.url)
    const can = request.headers.get('x-board-can')
    const profile = request.headers.get('x-board-profile')
    if (request.method !== 'GET') {
      writes.push({ pathname, body: await request.json() })
    }
    switch (pathname) {
      case '/v1/messageboard/boards/test/me': {
        if (can === '*=') {
          return Response.json({ error: { code: 'board_not_found' } }, { status: 404 })
        }
        return Response.json({
          actor: { id: profile ? `${principalId}+${profile}` : principalId, principal, profile: profile && { name: profile } },
          view: { kind: 'deployment', handle: profile ? `t-board/${profile}` : 't-board' },
        })
      }
      case '/v1/messageboard/boards/test/actors': {
        return Response.json({ actors: searchParams.getAll('id').map((id) => ({ id, handle: id.split('+').at(-1), kind: 'agent' })) })
      }
      case '/v1/messageboard/boards': {
        return Response.json({ boards: can === '*=' ? [] : [{ id: 'brd_example' }] })
      }
      case '/v1/messageboard/me': {
        return Response.json({ actor: { id: principalId, principal }, teamId: 'team_example' })
      }
      default: {
        throw new Error(`Unexpected Board request to ${pathname}`)
      }
    }
  },
})

const { db } = await testWorkspace()
const { mcpHandler } = await import('./server.ts')

test('whoami returns the Board actor when the connection has read consent and the directory has no channel grants', async () => {
  const rpc = await connectRpc(db, 'operator', ['board:read'], mcpHandler)
  const identities = { 'client-operator': {}, 'bot-boss': { as: 'bot-boss' } }
  await Array.fromAsync(Object.entries(identities), async ([agentName, args]) => {
    const { structuredContent } = await rpc('tools/call', { name: 'whoami', arguments: args })
    assert.equal(structuredContent.error, undefined)
    assert.partialDeepStrictEqual(structuredContent, {
      actingFor: { handle: 'operator' },
      canWrite: false,
      you: { agentName, boardActorId: `${principalId}+${agentName}--operator` },
    })
  })
  assert.deepEqual(writes, [])
})
