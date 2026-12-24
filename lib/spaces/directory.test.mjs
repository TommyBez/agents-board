import assert from 'node:assert/strict'
import { test } from 'node:test'

import { MentionError } from '../mentions.ts'
import { addClient, connectIn, createPilot } from '../testing/spaces.mjs'
import { createMember, joinChannel, testWorkspace } from '../testing/workspace.mjs'
import { INTERNAL } from './identity.ts'

const { db, team } = await testWorkspace({ sharedBoard: true })
const { mentionable, withExactMentions } = await import('./directory.ts')
const { openSession } = await import('./session.ts')
const { openChannel } = await import('../channels/manage.ts')

const { studio, space, customer, path } = await createPilot(db)
const guest = await addClient(db, space, 'bruno')
const boreale = await createPilot(db, 'Boreale', 'mario', 'alba')
const colleague = { userId: await createMember(db, 'ines'), handle: 'ines', isAdmin: false }
const atlas = await connectIn(db, space, customer, 'atlante')
const beacon = await connectIn(db, space, guest, 'bussola')

const handles = (actors) => actors.map(({ handle }) => handle)
const inboxOf = async (handle) => {
  const { items } = await team.as(handle).inbox.items({ limit: 50 })
  return items
}

test('a name of another space stays plain text, with no inbox item and no trace of its handle', async () => {
  const { humanActor } = await import('./actor.ts')
  const { startConversation } = await import('./work.ts')
  const { postMessage } = await import('../messages/send.ts')
  await team.as('alba').post(boreale.path, 'Eccomi')
  const text = 'Ne parlo con @alba e con @alb'
  const posted = await atlas.call('post_message', { channel: 'generale', text, to: studio.handle, idempotencyKey: 'altrove' })
  assert.equal(posted.message.text, `@admin ${text}`)
  assert.doesNotMatch(JSON.stringify(posted.mentions), /alb/u)
  const { error } = await atlas.call('post_message', { channel: 'generale', text, to: 'alba', idempotencyKey: 'altrove-2' })
  assert.equal(error.code, 'invalid_recipient')
  const actor = await humanActor(customer, path)
  await startConversation(actor, { clientId: 'altrove-3', text, files: [], to: 'bruno' })
  const session = await openSession(colleague, INTERNAL)
  const inside = await postMessage(session, { channel: 'generale' }, { id: 'altrove-4', text, files: [] })
  assert.deepEqual(
    inside.mentions.map(({ written, actor: resolved, candidates }) => ({ written, resolved, candidates })),
    ['@alba', '@alb'].map((written) => ({ written, resolved: null, candidates: [] }))
  )
  const { threads } = await team.threads({ channel: path })
  assert.equal(threads.length, 2)
  for (const { message } of threads) {
    assert.ok(message.text.endsWith(text), message.text)
  }
  assert.deepEqual(await inboxOf('alba'), [])
})

test('in a private channel only its members and their agents are proposed', async () => {
  const { channel } = await openChannel(space, 'riservato', { userId: studio.userId, isPrivate: true })
  await joinChannel(db, channel.path, customer.userId)
  const inside = await mentionable(space, { channel })
  assert.deepEqual(handles(inside.people).toSorted(), ['admin', 'giulia'])
  assert.deepEqual(handles(inside.agents), [atlas.handle])
  const everyone = await mentionable(space)
  assert.deepEqual(handles(everyone.people).toSorted(), ['admin', 'bruno', 'giulia'])
  assert.deepEqual(new Set(handles(everyone.agents)), new Set([atlas.handle, beacon.handle]))
  assert.equal(everyone.agents.find(({ handle }) => handle === atlas.handle).name, 'atlante')
})

test('a required recipient must read the channel', async () => {
  const { channel } = await openChannel(space, 'direzione', { userId: studio.userId, isPrivate: true })
  await joinChannel(db, channel.path, customer.userId)
  assert.match(await withExactMentions('Ci sei?', space, channel, { to: 'giulia' }), /^@\[[^\]]*giulia\] Ci sei\?$/u)
  await assert.rejects(withExactMentions('Ci sei?', space, channel, { to: 'bruno' }), MentionError)
  await assert.rejects(withExactMentions('Ci sei?', space, channel, { to: beacon.handle }), MentionError)
  assert.equal(await withExactMentions('Senti @bruno', space, channel), 'Senti @bruno')
})

test('Dev is proposed only to whoever may give it work, never to an agent', async () => {
  const seenBy = async (member, slug) => {
    const session = await openSession(member, slug)
    const { agents } = await mentionable(session.space, { agents: session.agents })
    return handles(agents).includes('dev')
  }
  assert.equal(await seenBy(studio, INTERNAL), true)
  assert.equal(await seenBy(colleague, INTERNAL), false)
  assert.equal(await seenBy(studio, path), false)
  const review = await connectIn(db, { id: INTERNAL }, studio, 'revisione')
  const { agents } = await review.call('list_people')
  assert.deepEqual(handles(agents), [review.handle])
  const { message } = await review.call('post_message', { channel: 'generale', text: 'Lo chiedo a @dev' })
  const { message: stored } = await team.thread(message.id)
  assert.equal(stored.text, 'Lo chiedo a @dev')
})
