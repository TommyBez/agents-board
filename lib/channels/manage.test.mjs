import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { INTERNAL } from '../spaces/identity.ts'
import { setLevel } from '../spaces/internal-agents.ts'
import { DEFAULT_FIELDS } from '../tasks/labels.ts'
import { actingAs } from '../testing/actions.mjs'
import { ADMIN, storeClaim } from '../testing/claims.mjs'
import { everywhereIn } from '../testing/places.mjs'
import { addColleague, connectIn, createPilot } from '../testing/spaces.mjs'
import * as setUp from '../testing/workspace.mjs'
import { channelAccess } from './visibility.ts'

const { channelPathOf, createMember, INTERNAL_SPACE, joinSpace, sessionOf } = setUp
const { db, team } = await setUp.testWorkspace()
const { addToChannel, archiveChannel, channelsForManager, openChannel, removeFromChannel, restoreChannel } = await import('./manage.ts')
const { getChannelMembers } = await import('./members.ts')
const { membership } = await import('../spaces/access.ts')
const { removeMember } = await import('../spaces/manage.ts')
const manager = await createMember(db, 'supervisor', { manager: true })
const taken = { ok: false, reason: 'name_taken' }

const readableBy = async (userId, spaceId = INTERNAL) => {
  const { channels } = await channelAccess(db, userId, { organizationId: spaceId })
  return channels.map(({ name }) => name)
}

const reads = async (userId, name, spaceId) => {
  const names = await readableBy(userId, spaceId)
  return names.includes(name)
}

const open = async (space, name, userId, isPrivate = true) => {
  const { channel } = await openChannel(space, name, { userId, isPrivate })
  return channel
}

test('a new channel gets a path nobody can guess from its name', async () => {
  const { space } = await createPilot(db, 'Cobalt', 'rita', 'ivo')
  const paths = await Array.fromAsync([true, false], async (isPrivate, i) => {
    const inInternal = await open(INTERNAL_SPACE, `secret-${i}`, manager, isPrivate)
    const inSpace = await open(space, `secret-${i}`, 'user-rita', isPrivate)
    assert.match(inInternal.path, /^general\/[a-f0-9]{8}$/u)
    assert.match(inSpace.path, new RegExp(`^${space.path}/[a-f0-9]{8}$`, 'u'))
    return [inInternal.path, inSpace.path]
  })
  assert.equal(new Set(paths.flat()).size, 4)
})

test('a name taken by a public, a private or an archived channel is refused the same way', async () => {
  const owner = await createMember(db, 'owner')
  const colleague = { userId: await createMember(db, 'colleague'), isPrivate: false }
  await openChannel(INTERNAL_SPACE, 'public', { userId: owner, isPrivate: false })
  await openChannel(INTERNAL_SPACE, 'private', { userId: owner, isPrivate: true })
  const old = await openChannel(INTERNAL_SPACE, 'old', { userId: owner, isPrivate: false })
  await setUp.archiveChannel(db, old.channel.path)
  const answers = await Promise.all(['public', 'private', 'old'].map(async (name) => await openChannel(INTERNAL_SPACE, name, colleague)))
  assert.deepEqual(answers, [taken, taken, taken])
  assert.deepEqual(await openChannel(INTERNAL_SPACE, 'general', { userId: owner, isPrivate: true }), taken)
})

test('a Board failure leaves no channel behind', async () => {
  const owner = await createMember(db, 'unlucky')
  const failure = mock.method(team, 'createChannel', async () => {
    await Promise.resolve()
    throw new Error('Board down')
  })
  await assert.rejects(openChannel(INTERNAL_SPACE, 'retry', { userId: owner, isPrivate: true }), /Board down/u)
  failure.mock.restore()
  assert.equal(await channelPathOf(db, INTERNAL, 'retry'), undefined)
  const { path } = await open(INTERNAL_SPACE, 'retry', owner, false)
  const access = await channelAccess(db, owner, { organizationId: INTERNAL })
  assert.deepEqual(access.named('retry'), { path, name: 'retry', isPrivate: false, space: INTERNAL })
})

test('a client opens a public channel and cannot open a private one', async () => {
  const { space, customer, studio } = await createPilot(db)
  const asClient = { ...space, side: 'client' }
  assert.deepEqual(await openChannel(asClient, 'confidential', { userId: customer.userId, isPrivate: true }), {
    ok: false,
    reason: 'team_only',
  })
  await open(space, 'confidential', studio.userId)
  await open(asClient, 'drafts', customer.userId, false)
  assert.deepEqual(await readableBy(customer.userId, space.id), ['drafts', 'general'])
  assert.deepEqual(await readableBy(studio.userId, space.id), ['confidential', 'drafts', 'general'])
})

test('a Team member adds people of either side; a client added to the channel cannot', async () => {
  const { space, studio, customer } = await createPilot(db, 'Amber', 'olga', 'piero')
  const luca = await createMember(db, 'luca')
  await joinSpace(db, luca, space.id, 'team')
  await createMember(db, 'stranger')
  const asClient = await membership(db, customer.userId, space.path)
  const { path } = await open(space, 'drafts', studio.userId)

  const unknown = { ok: false, reason: 'not_found' }
  assert.deepEqual(await addToChannel(luca, space, 'drafts', 'luca'), unknown)
  assert.deepEqual(await addToChannel(studio.userId, space, 'missing', 'luca'), unknown)
  assert.deepEqual(await addToChannel(studio.userId, space, 'general', 'luca'), unknown)
  assert.deepEqual(await addToChannel(studio.userId, INTERNAL_SPACE, 'drafts', 'luca'), unknown)

  assert.deepEqual(await addToChannel(studio.userId, space, 'drafts', 'luca'), { ok: true })
  assert.deepEqual(await addToChannel(luca, space, 'drafts', 'piero'), { ok: true })
  const { members } = await getChannelMembers(await sessionOf(studio, space.path), { path, name: 'drafts' })
  assert.deepEqual(
    members.map(({ handle, side }) => [handle, side]),
    [
      ['olga', 'team'],
      ['luca', 'team'],
      ['piero', 'client'],
    ]
  )
  assert.deepEqual(await readableBy(customer.userId, space.id), ['drafts', 'general'])
  assert.deepEqual(await addToChannel(customer.userId, asClient, 'drafts', 'stranger'), { ok: false, reason: 'team_only' })
  assert.deepEqual(await addToChannel(luca, space, 'drafts', 'stranger'), { ok: false, reason: 'not_in_space' })
  assert.deepEqual(await addToChannel(luca, space, 'drafts', 'olga'), { ok: false, reason: 'already_in' })
})

test('the creator and the manager remove anyone, anyone leaves, nobody else removes', async () => {
  const people = await Array.fromAsync(['ada', 'bice', 'carlo', 'dino'], async (handle) => await createMember(db, handle))
  const [ada, bice, carlo] = people
  const asManager = await membership(db, manager, INTERNAL)
  const asMember = await membership(db, ada, INTERNAL)
  await open(INTERNAL_SPACE, 'plan', ada)
  await Array.fromAsync(['bice', 'carlo', 'dino'], async (handle) => {
    assert.deepEqual(await addToChannel(ada, asMember, 'plan', handle), { ok: true })
  })
  const inside = async () => {
    const seen = await Promise.all(people.map(async (userId) => await readableBy(userId)))
    return ['ada', 'bice', 'carlo', 'dino'].filter((_, i) => seen[i].includes('plan'))
  }

  await assert.rejects(removeFromChannel(bice, asMember, 'plan', 'carlo'), /Only the channel creator and the manager/u)
  await assert.rejects(removeFromChannel('user-olga', asMember, 'plan', 'carlo'), /Channel not found/u)
  assert.deepEqual(await removeFromChannel(ada, asMember, 'plan', 'carlo'), { left: false, stopped: true })
  assert.deepEqual(await inside(), ['ada', 'bice', 'dino'])
  await assert.rejects(removeFromChannel(carlo, asMember, 'plan', 'dino'), /Channel not found/u)
  assert.equal(await reads(manager, 'plan'), false)
  assert.deepEqual(await removeFromChannel(manager, asManager, 'plan', 'dino'), { left: false, stopped: true })
  assert.deepEqual(await removeFromChannel(bice, asMember, 'plan', 'bice'), { left: true, stopped: true })
  assert.deepEqual(await inside(), ['ada'])
  await assert.rejects(removeFromChannel(manager, asManager, 'plan', 'dino'), /No one with handle dino in this channel/u)
  assert.deepEqual(await removeFromChannel(manager, asManager, 'plan', 'ada'), { left: false, stopped: true })
  assert.deepEqual(await inside(), [])
})

test('whoever goes out of a private channel leaves its open tasks without assignee and keeps those of the other channels', async () => {
  const elio = await createMember(db, 'elio')
  const fara = await createMember(db, 'fara')
  const space = await membership(db, elio, INTERNAL)
  const { path } = await open(INTERNAL_SPACE, 'accounts', elio)
  const { path: other } = await open(INTERNAL_SPACE, 'other-accounts', elio)
  await Array.fromAsync(['accounts', 'other-accounts'], async (name) => await addToChannel(elio, space, name, 'fara'))
  const { principal } = await team.me()
  const channels = [path, other, 'general']
  const tasks = await Array.fromAsync(channels, async (channel) => {
    const { task } = await team.tasks.create(channel, { text: 'Check the total', for: `${principal}+fara` })
    return task.id
  })
  const reminders = await Array.fromAsync(channels, async (channel) => {
    const { id } = await team.as('fara').schedule(channel, { text: 'Reminder', in: '1d' })
    return id
  })
  assert.deepEqual(await removeFromChannel(fara, space, 'accounts', 'fara'), { left: true, stopped: true })
  const assignees = await Array.fromAsync(tasks, async (id) => {
    const { message } = await team.thread(id)
    return message.task.for?.split('+').at(-1) ?? null
  })
  assert.deepEqual(assignees, [null, 'fara', 'fara'])
  const schedules = await team.schedules({})
  assert.deepEqual(
    reminders.map((id) => schedules.some((schedule) => schedule.id === id)),
    [false, true, true]
  )
})

const placeOf = async (space, boss) => ({
  space,
  manager: { userId: boss.userId, handle: boss.handle },
  asManager: await membership(db, boss.userId, space.path),
  creator: await addColleague(db, space, `create-${boss.handle}`),
})
const { space: jasper, studio: diana } = await createPilot(db, 'Jasper', 'diana', 'ettore')
const everywhere = everywhereIn({
  Internal: await placeOf(INTERNAL_SPACE, { userId: manager, handle: 'supervisor' }),
  'a client space': await placeOf(jasper, diana),
})

everywhere(
  'removing the contact from a private channel leaves the task stopped, to be proposed again',
  async ({ space, manager: boss, asManager, creator }) => {
    const { taskFor } = await import('../tasks/actor.ts')
    const { askForDecision, claimTask } = await import('../tasks/commands.ts')
    const { currentDecision, decisionHistory } = await import('../tasks/decisions.ts')
    const { stopOf } = await import('../tasks/stops.ts')
    const { path } = await open(space, 'tender', creator.userId)
    await addToChannel(creator.userId, space, 'tender', boss.handle)
    const { task } = await team.as(creator.handle).tasks.create(path, { text: 'Prepare the offer', noSync: true })
    const act = async (change, ...input) => {
      const { actor, root } = await taskFor(creator, task.id)
      return await change(actor, root, ...input)
    }
    const propose = async (replaces) => {
      const { message } = await team.thread(task.id)
      const proposal = { side: 'team', question: 'Shall we take part?', consequence: 'the offer goes out.', replaces }
      return await act(askForDecision, { epoch: message.task.epoch, ...proposal })
    }
    const stop = async () => {
      const [{ message }, decision] = await Promise.all([team.thread(task.id), currentDecision(db, space.id, task.id)])
      return stopOf(message, decision)
    }
    await act(claimTask, 300)
    await propose()
    assert.deepEqual(await stop(), { kind: 'decision', waitsFor: boss.handle })

    assert.deepEqual(await removeFromChannel(boss.userId, asManager, 'tender', boss.handle), { left: true, stopped: true })
    assert.deepEqual(await stop(), { kind: 'proposal', waitsFor: null })
    await assert.rejects(propose(1), { code: 'decision_contact_outside' })

    await addToChannel(creator.userId, space, 'tender', boss.handle)
    await propose(1)
    assert.deepEqual(await stop(), { kind: 'decision', waitsFor: boss.handle })
    await removeFromChannel(creator.userId, space, 'tender', creator.handle)
    assert.equal(await stop(), null)
    const history = await decisionHistory(db, space.id, task.id)
    assert.deepEqual(
      history.map(({ status }) => status),
      ['withdrawn', 'superseded']
    )
  }
)

everywhere(
  'a question that waited for whoever goes out of a private channel passes to the manager, who is told if they read it',
  async ({ space, manager: boss, creator }) => {
    const { taskFor } = await import('../tasks/actor.ts')
    const { askQuestion, claimTask } = await import('../tasks/commands.ts')
    const asker = await addColleague(db, space, `asks-${boss.handle}`)
    const passed = async (name, others) => {
      const { path } = await open(space, name, creator.userId)
      await Array.fromAsync(others, async ({ handle }) => await addToChannel(creator.userId, space, name, handle))
      const { task } = await team.as(creator.handle).tasks.create(path, { text: 'Prepare the offer', noSync: true })
      const act = async (change, input) => {
        const { actor, root } = await taskFor(asker, task.id)
        return await change(actor, root, input)
      }
      await act(claimTask, 300)
      await act(askQuestion, { question: 'Which price list?' })
      await removeFromChannel(creator.userId, space, name, creator.handle)
      const { message, replies } = await team.thread(task.id)
      const { items } = await team.as(boss.handle).inbox.items({ unread: true })
      return [message.labels.answerer, replies.length, items.some(({ thread }) => thread === task.id)]
    }
    assert.deepEqual(await passed('offer', [asker, boss]), [boss.handle, 2, true])
    assert.deepEqual(await passed('offer-closed', [asker]), [boss.handle, 1, false])
  }
)

test('a task Dev is working on goes back without assignee when the administrator goes out of the channel', async () => {
  await createMember(db, 'livia')
  const space = await membership(db, ADMIN, INTERNAL)
  const { path } = await open(INTERNAL_SPACE, 'release', ADMIN)
  await addToChannel(ADMIN, space, 'release', 'livia')
  const { principal } = await team.me()
  const { task } = await team.tasks.create(path, { text: 'Prepare the release', for: `${principal}+dev` })
  const { epoch, token, until } = await team.as('dev').tasks.claim(task.id)
  await storeClaim(db, { taskId: task.id, epoch, token, until: new Date(until) })
  assert.deepEqual(await removeFromChannel(ADMIN, space, 'release', 'admin'), { left: true, stopped: true })
  const { message } = await team.thread(task.id)
  assert.equal(message.task.state, 'ready')
  assert.equal(message.task.for ?? null, null)
})

test('the channel survives its creator, and a new invitation does not give it back', async () => {
  const gaia = await createMember(db, 'gaia')
  const hugo = await createMember(db, 'hugo')
  await createMember(db, 'iris')
  const space = await membership(db, gaia, INTERNAL)
  await open(INTERNAL_SPACE, 'legacy', gaia)
  await addToChannel(gaia, space, 'legacy', 'hugo')
  assert.equal(await removeMember(manager, INTERNAL, gaia), true)
  await joinSpace(db, gaia, INTERNAL, 'team')
  assert.equal(await reads(gaia, 'legacy'), false)
  assert.equal(await reads(hugo, 'legacy'), true)
  assert.deepEqual(await addToChannel(hugo, space, 'legacy', 'iris'), { ok: true })
  await assert.rejects(removeFromChannel(gaia, space, 'legacy', 'iris'), /Channel not found/u)
  await assert.rejects(removeFromChannel(hugo, space, 'legacy', 'iris'), /Only the channel creator/u)
})

test('only the manager archives and restores, never #general, in every space', async () => {
  const { space: aurora, studio } = await createPilot(db, 'Sapphire', 'nives', 'quinto')
  const colleague = await createMember(db, 'remo')
  await joinSpace(db, colleague, aurora.id, 'team')
  const internal = await membership(db, manager, INTERNAL)
  const places = [
    [internal, manager],
    [aurora, studio.userId],
  ]
  await Array.fromAsync(places, async ([space, userId]) => {
    const asColleague = await membership(db, colleague, space.path)
    const { path } = await open(space, 'finished', colleague)
    const { id } = await team.as('remo').schedule(path, { text: 'Reminder', in: '1d' })
    await assert.rejects(archiveChannel(colleague, asColleague, 'finished'), /Only the manager can do this/u)
    await assert.rejects(restoreChannel(asColleague, 'finished'), /Only the manager can do this/u)
    await assert.rejects(archiveChannel(userId, space, 'general'), /#general can’t be archived/u)
    await assert.rejects(archiveChannel(userId, space, 'missing'), /Channel not found/u)
    await assert.rejects(restoreChannel(space, 'finished'), /This channel is not archived/u)
    assert.deepEqual(await archiveChannel(userId, space, 'finished'), { stopped: true })
    assert.equal(await reads(colleague, 'finished', space.id), false)
    const schedules = await team.schedules({})
    assert.equal(
      schedules.some((schedule) => schedule.id === id),
      false
    )
    await assert.rejects(removeFromChannel(userId, space, 'finished', 'remo'), /Channel not found/u)
    await restoreChannel(space, 'finished')
    assert.equal(await reads(colleague, 'finished', space.id), true)
    assert.equal(await reads(userId, 'finished', space.id), false)
  })
})

test('the manager sees the private channels they are not in, with people and task titles, and none of the text after the first line', async () => {
  const { space, studio } = await createPilot(db, 'Jade', 'silvia', 'tullio')
  const vera = await createMember(db, 'vera')
  await joinSpace(db, vera, space.id, 'team')
  const asTeam = await membership(db, vera, space.path)
  const managed = async () => await channelsForManager(await sessionOf(studio, space.path))
  assert.deepEqual(await managed(), { closed: [], archived: [], openTasks: 0 })

  const { path } = await open(space, 'negotiation', vera)
  await addToChannel(vera, asTeam, 'negotiation', 'tullio')
  await open(space, 'open', vera, false)
  await open(space, 'empty', vera)
  await removeFromChannel(vera, asTeam, 'empty', 'vera')
  const { principal } = await team.me()
  const text = `Ask @[${principal}+tullio] for the price list\nMaximum discount is confidential`
  const { task } = await team.as('vera').tasks.create(path, { text, for: `${principal}+tullio` })
  const { task: done } = await team.as('vera').tasks.create(path, { text: 'Already closed' })
  await team.as('vera').tasks.cancel(done.id, 'No longer needed')
  await team.as('vera').tasks.create(space.path, { text: 'In the public channel' })
  await team.as('vera').tasks.create(space.path, { text: 'Of someone who left', for: `${principal}+atlas--tullio` })
  const { path: old } = await open(space, 'retired', vera)
  await team.as('vera').tasks.create(old, { text: 'Left behind\nA confidential note' })
  await archiveChannel(studio.userId, space, 'retired')
  assert.deepEqual(await readableBy(studio.userId, space.id), ['general', 'open'])

  const { closed, archived, openTasks } = await managed()
  const shown = closed.map(({ receivers, ...channel }) => ({ ...channel, receivers: receivers.map(({ handle }) => handle) }))
  assert.deepEqual(shown, [
    { name: 'empty', owner: 'vera', members: [], receivers: [], tasks: [] },
    {
      name: 'negotiation',
      owner: 'vera',
      members: [
        { handle: 'vera', name: 'vera Test', side: 'team' },
        { handle: 'tullio', name: 'tullio Test', side: 'client' },
      ],
      receivers: ['tullio', 'vera'],
      tasks: [
        {
          id: task.id,
          title: 'Ask @tullio for the price list',
          state: 'ready',
          epoch: 0,
          assignee: 'tullio',
          stop: null,
          can: { assign: true, unblock: false, withdraw: false, cancel: true },
        },
      ],
    },
  ])
  const [{ archivedAt, ...retired }] = archived
  assert.ok(archivedAt instanceof Date)
  assert.deepEqual(retired, { name: 'retired', isPrivate: true, archivedBy: 'silvia', openTasks: 1 })
  assert.equal(archived.length, 1)
  assert.equal(openTasks, 4)
  assert.doesNotMatch(JSON.stringify({ closed, archived }), /confidential/u)
})

test('the manager outside a private channel reassigns, unblocks, withdraws and cancels, and never receives the text', async (t) => {
  const actions = await import('../tasks/actions.ts')
  const { space, studio } = await createPilot(db, 'Onyx', 'sara', 'tito')
  const zeno = await addColleague(db, space, 'zeno')
  await Array.fromAsync(['yuri', 'wanda'], async (handle) => await addColleague(db, space, handle))
  const session = await sessionOf(studio, space.path)
  const { path } = await open(space, 'offer', zeno.userId)
  await Array.fromAsync(['yuri', 'tito'], async (handle) => await addToChannel(zeno.userId, space, 'offer', handle))
  const bot = await connectIn(db, space, zeno, 'review')
  await connectIn(db, space, zeno, 'reader', ['board:read'])
  const { principal } = await team.me()
  const create = async (title) => {
    const text = `${title}\nThe margin is confidential`
    const { task } = await team.as('yuri').tasks.create(path, { text, for: `${principal}+${bot.handle}`, noSync: true })
    return task.id
  }
  const held = async (title) => {
    const id = await create(title)
    const { claim } = await bot.call('claim_task', { id })
    return { id, epoch: claim.epoch }
  }
  const ready = await create('Write the offer')
  const asked = await held('Choose the supplier')
  await bot.call('block_task', { ...asked, question: 'What discount is confidential?' })
  const pending = await held('Send the offer')
  const proposal = { side: 'client', question: 'Do you accept the confidential clause?', consequence: 'the confidential clause applies.' }
  await bot.call('request_decision', { ...pending, ...proposal })

  const list = async () => {
    const { closed } = await channelsForManager(session)
    assert.doesNotMatch(JSON.stringify(closed), /confidential/u)
    return closed[0]
  }
  const { receivers, tasks } = await list()
  assert.deepEqual(
    receivers.map(({ handle }) => handle),
    [bot.handle, 'tito', 'yuri', 'zeno']
  )
  const nothing = { assign: false, unblock: false, withdraw: false, cancel: true }
  const byTitle = Object.fromEntries(tasks.map(({ title, stop, can }) => [title, { stop, can }]))
  assert.deepEqual(byTitle, {
    'Write the offer': { stop: null, can: { ...nothing, assign: true } },
    'Choose the supplier': { stop: { kind: 'question', waitsFor: 'yuri' }, can: { ...nothing, assign: true, unblock: true } },
    'Send the offer': { stop: { kind: 'decision', waitsFor: 'tito' }, can: { ...nothing, withdraw: true } },
  })

  const as = async (userId, action, ...input) => await actingAs(t, userId, async () => await actions[action](...input))
  const bySara = async (action, ...input) => await as(studio.userId, action, ...input)
  const epochOf = async (id) => {
    const { tasks: listed } = await list()
    return listed.find((task) => task.id === id).epoch
  }
  const reassign = { id: ready, expected: bot.handle }
  const done = { ok: true }
  const closed = { ok: false, error: 'Channel unavailable.' }
  const outside = { ok: false, error: 'Assignee unavailable in this channel.' }
  assert.deepEqual(await bySara('assignTask', { ...reassign, assignee: 'wanda' }), outside)
  assert.deepEqual(await bySara('assignTask', { ...reassign, assignee: 'sara' }), outside)
  assert.deepEqual(await bySara('assignTask', { ...reassign, assignee: 'zeno' }), done)
  const { id: question } = asked
  const work = { id: question, epoch: await epochOf(question) }
  const answer = { action: 'answer', text: 'The 10%', question: 'What discount is confidential?', clientId: 'answer-1' }
  assert.deepEqual(await bySara('taskWork', { ...work, ...answer }), closed)
  assert.deepEqual(await bySara('updateTaskFields', { id: question, fields: DEFAULT_FIELDS, expected: DEFAULT_FIELDS }), closed)
  assert.deepEqual(await as('user-wanda', 'taskWork', { ...work, action: 'unblock' }), { ok: false, error: 'Task not found.' })
  assert.deepEqual(await bySara('taskWork', { ...work, action: 'unblock' }), done)
  const { id: decision } = pending
  const formal =
    'The task is waiting for a formal decision: only the contact can answer. The person who requested it or the manager can withdraw it.'
  const unblocking = { id: decision, epoch: await epochOf(decision), action: 'unblock' }
  assert.deepEqual(await bySara('taskWork', unblocking), { ok: false, error: formal })
  const withdrawal = await bySara('withdrawDecision', { id: decision, epoch: await epochOf(decision) })
  assert.deepEqual(withdrawal, { ok: true, notice: 'Request withdrawn. The task is back in To do.' })
  assert.deepEqual(await bySara('cancelTask', { id: decision }), done)

  const after = await list()
  assert.deepEqual(
    after.tasks.map(({ title, state, assignee }) => [title, state, assignee]),
    [
      ['Write the offer', 'ready', 'zeno'],
      ['Choose the supplier', 'ready', bot.handle],
    ]
  )
  const { replies } = await team.thread(question)
  assert.equal(replies.length, 1)
})

test('Dev is offered for the tasks of a private channel only when whoever may give it work reads it', async () => {
  await setLevel(db, INTERNAL, 'dev', 'team')
  const pino = await createMember(db, 'pino')
  await open(INTERNAL_SPACE, 'inside', manager)
  await open(INTERNAL_SPACE, 'outside', pino)
  const { closed } = await channelsForManager(await sessionOf({ userId: manager, handle: 'supervisor' }))
  const receivers = Object.fromEntries(closed.map((channel) => [channel.name, channel.receivers.map(({ handle }) => handle)]))
  assert.deepEqual([receivers.inside, receivers.outside], [['dev', 'supervisor'], ['pino']])
})
