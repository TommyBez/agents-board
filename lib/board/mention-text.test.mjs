import assert from 'node:assert/strict'
import { test } from 'node:test'

import { board } from '@vercel/board'
import { local } from '@vercel/board/backend-local'

import { pluck } from '../testing/pluck.mjs'
import { boardPrincipal, profileActor } from './connection.ts'
import { mentionsAsHandles, mentionsDev, toExactMentions } from './mention-text.ts'

test('only a complete Dev mention in prose can open a thread', () => {
  for (const text of ['@dev guarda qui', 'ciao @Dev, puoi?', 'ok @[vercel:project:one+dev] grazie', '@dev.']) {
    assert.equal(mentionsDev(text), true, text)
  }
  for (const text of [
    '@developer',
    '@dev.ops',
    '@dev-ops',
    'foo@dev',
    '@x/dev',
    '@dev/tools',
    '`@dev`',
    '```\n@dev\n```',
    'dev',
    '@[p:x+devops]',
  ]) {
    assert.equal(mentionsDev(text), false, text)
  }
})

test('shared profiles are addressed by their exact actor ID, without touching code, emails or qualified names', () => {
  const handles = new Set(['maria', 'claude--bea', 'dev'])
  const write = (text) => toExactMentions(text, (name) => (handles.has(name) ? profileActor('p:x', name) : null))
  const prose = 'Ciao @Maria, @claude--bea e @dev.'
  const stored = write(prose)
  assert.equal(stored, 'Ciao @[p:x+maria], @[p:x+claude--bea] e @[p:x+dev].')
  assert.equal(mentionsAsHandles(stored), 'Ciao @maria, @claude--bea e @dev.')
  assert.equal(write(stored), stored)
  const literal = '`@maria` e @ghost\n```\n@dev\n``` mail a@maria.it @[p:x+dev] @proj/maria @dev.ops'
  assert.equal(write(literal), literal)
  const data = '`@[p:x+dev]`\n```json#card@1\n{"owner":"@[p:x+maria]"}\n```'
  assert.equal(mentionsAsHandles(write(`${prose}\n${data}`)), `Ciao @maria, @claude--bea e @dev.\n${data}`)
})

test('Board finds a rewritten mention in the local recipient’s inbox, including before their first post', async (t) => {
  const backend = local({ memory: true })
  t.after(async () => {
    await backend.close()
  })
  const team = board({ backend })
  const sender = team.as('maria')
  const principal = await boardPrincipal(team)
  const text = toExactMentions('ciao @Dev!', (name) => profileActor(principal, name))
  const message = await sender.post('generale', text)
  await sender.post('generale', '`@dev`')
  const { threads } = await team.as('dev').threads({ channel: 'generale', mentions: 'me' })
  assert.deepEqual(pluck(pluck(threads, 'message'), 'id'), [message.id])
  assert.equal(mentionsDev(threads[0].message.text), true)
})
