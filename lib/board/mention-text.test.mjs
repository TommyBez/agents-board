import assert from 'node:assert/strict'
import { test } from 'node:test'

import { mentionsDev } from '../dev-agent/identity.ts'
import { testWorkspace } from '../testing/workspace.mjs'
import { boardPrincipal, profileActor } from './connection.ts'
import { mentionsAsHandles, toExactMentions } from './mention-text.ts'

test('shared profiles are addressed by their exact actor ID, without touching code, emails or qualified names', () => {
  const handles = new Set(['maria', 'claude--bea', 'dev'])
  const write = (text) => toExactMentions(text, (name) => (handles.has(name) ? profileActor('p:x', name) : null))
  const prose = 'Hi @Maria, @claude--bea and @dev.'
  const stored = write(prose)
  assert.equal(stored, 'Hi @[p:x+maria], @[p:x+claude--bea] and @[p:x+dev].')
  assert.equal(mentionsAsHandles(stored), 'Hi @maria, @claude--bea and @dev.')
  assert.equal(write(stored), stored)
  const literal = '`@maria` and @ghost\n```\n@dev\n``` mail a@maria.com @[p:x+dev] @proj/maria @dev.ops'
  assert.equal(write(literal), literal)
  const data = '`@[p:x+dev]`\n```json#card@1\n{"owner":"@[p:x+maria]"}\n```'
  assert.equal(mentionsAsHandles(write(`${prose}\n${data}`)), `Hi @maria, @claude--bea and @dev.\n${data}`)
})

test('Board finds a rewritten mention in the local recipient’s inbox, including before their first post', async () => {
  const { team } = await testWorkspace()
  const sender = team.as('maria')
  const principal = await boardPrincipal(team)
  const text = toExactMentions('hi @Dev!', (name) => profileActor(principal, name))
  const message = await sender.post('general', text)
  await sender.post('general', '`@dev`')
  const inbox = await team.as('dev').threads({ channel: 'general', mentions: 'me' })
  assert.deepEqual(
    inbox.threads.map((item) => item.message.id),
    [message.id]
  )
  assert.equal(mentionsDev(inbox.threads[0].message.text), true)
})
