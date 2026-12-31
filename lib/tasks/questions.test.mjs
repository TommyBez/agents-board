import assert from 'node:assert/strict'
import { test } from 'node:test'

import { BoardError } from '@vercel/board'

import { SYSTEM_HANDLE } from '../agents.ts'
import { handleOf } from '../board/actors.ts'
import { mentionsAsHandles } from '../board/mention-text.ts'
import { INTERNAL } from '../spaces/identity.ts'
import { setLevel } from '../spaces/internal-agents.ts'
import { bothPlaces, everywhereIn } from '../testing/places.mjs'
import { connectIn } from '../testing/spaces.mjs'
import { channelPathOf, joinChannel, leaveChannel, testWorkspace } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace({ channels: ['product'] })
const { openChannel } = await import('../channels/manage.ts')
const { taskFor } = await import('./actor.ts')
const { askQuestion, assignTask, claimTask, permissionsOn, unblockTask } = await import('./commands.ts')

const places = await bothPlaces(db, 'product')
const everywhere = everywhereIn(places)

const QUESTION = 'Which of the two versions?'

const taskBy = async (handle, channel) => {
  const { task } = await team.as(handle).tasks.create(channel, { text: 'Prepare the notes', noSync: true })
  return task.id
}

const run = async (who, id, change, ...input) => {
  const { actor, root } = await taskFor(who, id)
  return await change(actor, root, ...input)
}

const held = async (id) => {
  const { message } = await team.thread(id)
  const { state, epoch, blocked } = message.task
  return { state, epoch, blocked, answerer: message.labels.answerer }
}

const repliesIn = async (id) => {
  const { replies } = await team.thread(id)
  return replies.map(({ text }) => text)
}

const notices = async (id) => {
  const { replies } = await team.thread(id)
  return replies.filter((reply) => handleOf(reply) === SYSTEM_HANDLE).map(({ text }) => mentionsAsHandles(text))
}

const mentioned = async ({ handle }, id) => {
  const { items } = await team.as(handle).inbox.items({ unread: true })
  return items.some(({ thread, reasons }) => thread === id && reasons.includes('mention'))
}

const privateChannel = async ({ space }, name, owner) => {
  const { ok } = await openChannel(space, name, { userId: owner.userId, isPrivate: true })
  assert.equal(ok, true)
  return await channelPathOf(db, space.id, name)
}

everywhere('a question names and notifies the creator’s person', async (place) => {
  const { atlas, channel, creator, manager, requester, reviewer } = place
  await Array.fromAsync([creator.handle, atlas.handle], async (author) => {
    const id = await taskBy(author, channel)
    const { claim } = await reviewer.call('claim_task', { id })
    const { task, notification } = await reviewer.call('block_task', { id, epoch: claim.epoch, question: QUESTION })
    assert.equal(notification.waitsFor, creator.handle)
    assert.equal(notification.warning, undefined)
    assert.deepEqual([task.task.stop, task.task.waitsFor], ['question', creator.handle])
    assert.deepEqual(await held(id), {
      state: 'blocked',
      epoch: claim.epoch,
      blocked: { kind: 'needs_input', reason: QUESTION },
      answerer: creator.handle,
    })
    assert.equal(await mentioned(creator, id), true)
    assert.equal(await mentioned(manager, id), false)
    const { root, replies } = await atlas.call('read_thread', { id })
    assert.deepEqual([root.task.stop, root.task.waitsFor], ['question', creator.handle])
    assert.deepEqual(
      replies.map((reply) => [reply.id, reply.text]),
      [[notification.reply, `@${creator.handle} ${QUESTION}`]]
    )
    const { tasks } = await atlas.call('list_tasks', { compact: true, state: 'blocked' })
    const listed = tasks.find((row) => row.id === id)
    assert.deepEqual([listed.blocked, listed.stop, listed.waitsFor], [QUESTION, 'question', creator.handle])
    await assert.rejects(run(requester, id, unblockTask), { code: 'task_not_owned' })
  })
})

everywhere('a question of the creator names the manager, one of their agent names the creator', async (place) => {
  const { atlas, channel, creator, manager } = place
  const mine = await taskBy(creator.handle, channel)
  const { waitsFor } = await run(creator, mine, askQuestion, { question: QUESTION })
  assert.equal(waitsFor, manager.handle)
  assert.equal(await mentioned(manager, mine), true)
  const theirs = await taskBy(atlas.handle, channel)
  const { epoch } = await held(theirs)
  const { notification } = await atlas.call('block_task', { id: theirs, epoch, question: QUESTION })
  assert.equal(notification.waitsFor, creator.handle)
  const alone = await taskBy(manager.handle, channel)
  const asked = await run(manager, alone, askQuestion, { question: QUESTION })
  assert.equal(asked.waitsFor, manager.handle)
})

everywhere('a question names the manager when the creator no longer reads the channel', async (place) => {
  const { creator, manager, requester } = place
  const channel = await privateChannel(place, 'drafts', requester)
  await joinChannel(db, channel, creator.userId)
  const id = await taskBy(creator.handle, channel)
  await leaveChannel(db, channel, creator.userId)
  await joinChannel(db, channel, manager.userId)
  await run(requester, id, claimTask, 300)
  const { waitsFor } = await run(requester, id, askQuestion, { question: QUESTION })
  assert.equal(waitsFor, manager.handle)
})

everywhere('a question nobody can read is refused and the task is unchanged', async (place) => {
  const { creator, requester } = place
  const channel = await privateChannel(place, 'confidential', requester)
  await joinChannel(db, channel, creator.userId)
  const id = await taskBy(creator.handle, channel)
  await leaveChannel(db, channel, creator.userId)
  await run(requester, id, claimTask, 300)
  const before = await held(id)
  assert.equal(before.state, 'claimed')
  await assert.rejects(run(requester, id, askQuestion, { question: QUESTION }), { code: 'owner_unavailable' })
  assert.deepEqual(await held(id), before)
  assert.deepEqual(await repliesIn(id), [])
})

everywhere('a second question at the same epoch is posted too', async (place) => {
  const { channel, creator, manager } = place
  const id = await taskBy(creator.handle, channel)
  const first = await run(creator, id, askQuestion, { question: QUESTION })
  await run(manager, id, unblockTask)
  const second = await run(creator, id, askQuestion, { question: 'And in which language?' })
  assert.equal(first.task.task.epoch, second.task.task.epoch)
  assert.notEqual(first.reply, second.reply)
  const posted = await repliesIn(id)
  assert.equal(posted.length, 2)
  assert.match(posted[1], /And in which language\?$/u)
})

everywhere('a stale epoch or a task held by someone else asks nothing', async (place) => {
  const { channel, creator, requester, stranger } = place
  const id = await taskBy(creator.handle, channel)
  const { epoch } = await run(requester, id, claimTask, 300)
  const before = await held(id)
  await assert.rejects(run(requester, id, askQuestion, { question: QUESTION, epoch: epoch - 1 }), { code: 'stale_epoch' })
  await assert.rejects(run(stranger, id, askQuestion, { question: QUESTION }), { code: 'task_claimed' })
  await assert.rejects(run(creator, id, askQuestion, { question: QUESTION }), { code: 'task_claimed' })
  assert.deepEqual(await held(id), before)
  assert.deepEqual(await repliesIn(id), [])
})

everywhere('a question stops the task even when its message is not posted', async (place, t) => {
  const { channel, creator, requester } = place
  t.mock.method(console, 'error', () => {})
  const id = await taskBy(creator.handle, channel)
  const { epoch } = await run(requester, id, claimTask, 300)
  const { actor, root } = await taskFor(requester, id)
  t.mock.method(actor.board, 'reply', async () => await Promise.reject(new BoardError('unavailable', 'offline', 503)))
  const { waitsFor, reply } = await askQuestion(actor, root, { question: QUESTION, epoch })
  assert.deepEqual([waitsFor, reply], [creator.handle, null])
  const { state } = await held(id)
  assert.equal(state, 'blocked')
})

test('a task stopped by a question and given to Dev waits for whoever gave it', async () => {
  const { channel, creator, manager, requester } = places.Internal
  await setLevel(db, INTERNAL, 'dev', 'team')
  const id = await taskBy(creator.handle, channel)
  await run(requester, id, claimTask, 300)
  await run(requester, id, askQuestion, { question: QUESTION })
  await run(manager, id, assignTask, 'dev')
  const { state, answerer } = await held(id)
  assert.deepEqual([state, answerer], ['blocked', manager.handle])
  const { answerInThread } = await run(manager, id, permissionsOn)
  assert.equal(answerInThread, true)
})

const askedByDev = async ({ channel, creator, requester }, giver) => {
  const id = await taskBy(creator.handle, channel)
  await run(requester, id, claimTask, 300)
  await run(requester, id, askQuestion, { question: QUESTION })
  await run(giver, id, assignTask, 'dev')
  const { answerer } = await held(id)
  assert.equal(answerer, giver.handle)
  return id
}

everywhere('a question of Dev passes to the manager when its task goes to a person and who gave it cannot answer', async (place) => {
  const { creator, manager, requester, reviewer, space, stranger } = place
  await setLevel(db, space.id, 'dev', 'everyone')
  const byHand = await askedByDev(place, requester)
  await run(requester, byHand, assignTask, stranger.handle)
  const byAgent = await askedByDev(place, requester)
  const { task } = await reviewer.call('assign_task', { id: byAgent, assignTo: null })
  assert.deepEqual([task.task.stop, task.task.waitsFor], ['question', manager.handle])
  await Array.fromAsync([byHand, byAgent], async (id) => {
    const { state, answerer } = await held(id)
    assert.deepEqual([state, answerer], ['blocked', manager.handle])
    assert.deepEqual(await notices(id), [`@${manager.handle} ${QUESTION}`])
    assert.equal(await mentioned(manager, id), true)
    await run(manager, id, unblockTask)
  })
  await Array.fromAsync([creator, manager], async (giver) => {
    const id = await askedByDev(place, giver)
    await run(requester, id, assignTask, stranger.handle)
    const { answerer } = await held(id)
    assert.equal(answerer, giver.handle)
    assert.deepEqual(await notices(id), [])
    await run(giver, id, unblockTask)
  })
})

everywhere('the manager who takes a task from Dev in a private channel they do not read answers its question', async (place) => {
  const { creator, manager, requester, space, stranger } = place
  await setLevel(db, space.id, 'dev', 'everyone')
  const channel = await privateChannel(place, 'deliveries', requester)
  await joinChannel(db, channel, creator.userId)
  await joinChannel(db, channel, stranger.userId)
  const id = await askedByDev({ ...place, channel }, requester)
  const { actor, root, reads } = await taskFor(manager, id)
  assert.equal(reads, false)
  await assignTask(actor, root, stranger.handle, undefined, reads)
  const { state, answerer } = await held(id)
  assert.deepEqual([state, answerer], ['blocked', manager.handle])
})

everywhere('an agent of the creator or of the manager answers and unblocks', async (place) => {
  const { atlas, channel, creator, manager, space, reviewer } = place
  const agenda = await connectIn(db, space, manager, 'agenda')
  await Array.fromAsync([atlas, agenda], async ({ call, handle }) => {
    const id = await taskBy(creator.handle, channel)
    const { claim } = await reviewer.call('claim_task', { id })
    const { epoch } = claim
    const { notification } = await reviewer.call('block_task', { id, epoch, question: QUESTION })
    const reply = { after: notification.reply, answer: 'The second one', idempotencyKey: `answer-${id}` }
    const { error } = await reviewer.call('unblock_task', { id, epoch, ...reply })
    assert.equal(error.code, 'task_not_owned')
    const { outcome } = await call('unblock_task', { id, epoch, ...reply })
    assert.equal(outcome, 'unblocked', handle)
    const posted = await repliesIn(id)
    assert.equal(posted.at(-1), 'The second one')
    const { state } = await held(id)
    assert.equal(state, 'ready')
  })
})
