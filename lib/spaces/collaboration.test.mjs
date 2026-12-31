import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { actingAs } from '../testing/actions.mjs'
import { actorIn, addClient, addColleague, connectIn, createPilot } from '../testing/spaces.mjs'
import { joinSpace, sessionOf, testWorkspace } from '../testing/workspace.mjs'
import { INTERNAL } from './identity.ts'

const { db, team } = await testWorkspace()

const refused = async (call, name, args, code) => {
  const { error } = await call(name, args)
  assert.equal(error?.code, code, name)
}

const taskState = async (id) => {
  const { message } = await team.thread(id)
  return message.task.state
}

test('two customer spaces share a Board without sharing agent grants, files, people or decisions', async () => {
  const { answerDecision, deliverDecision } = await import('../tasks/decision-answer.ts')
  const { decisionHistory } = await import('../tasks/decisions.ts')
  const { changeStatus, removeMember } = await import('./manage.ts')
  const { bindConnection } = await import('../connections/consent.ts')
  const { channelAccess } = await import('../channels/visibility.ts')
  const { openSession } = await import('./session.ts')
  const { studio, space, customer, path } = await createPilot(db)
  const guest = await addClient(db, space, 'bruno')
  const second = await createPilot(db, 'Borealis', 'mario', 'alba')
  const atlas = await connectIn(db, space, customer, 'atlas')
  const review = await connectIn(db, space, studio, 'review')
  const other = await connectIn(db, second.space, second.customer, 'atlas')
  const ca = atlas.call
  const sa = review.call
  const oa = other.call
  const observer = await connectIn(db, space, guest, 'observer', ['board:read'])
  assert.equal(observer.me.canWrite, false)
  const unwritable = { as: 'observer', channel: 'general', text: 'Cannot write', to: studio.handle, idempotencyKey: 'read-only' }
  const denied = await observer.send('tools/call', { name: 'post_message', arguments: unwritable })
  assert.equal(denied.status, 403)
  assert.match(await denied.text(), /insufficient_scope/u)
  const { threads } = await team.threads({ channel: path })
  assert.equal(threads.length, 0)
  const { allowed } = await channelAccess(db, customer.userId, { organizationId: INTERNAL })
  assert.equal(allowed.size, 0)
  assert.equal(await bindConnection(customer.userId, atlas.clientId, { spaces: [{ spaceId: INTERNAL, access: 'read' }] }), false)
  const { channels } = await ca('list_channels')
  assert.deepEqual(
    channels.map((c) => c.name),
    ['general']
  )
  const people = await ca('list_people')
  assert.equal(atlas.me.space.side, 'client')
  assert.equal(review.me.space.side, 'team')
  const teamBriefing = await sa('get_briefing')
  assert.equal(teamBriefing.space.side, 'team')
  assert.equal(people.agents.find((p) => p.handle === review.handle).side, 'team')
  assert.equal(people.people.find((p) => p.handle === customer.handle).side, 'client')
  assert.deepEqual(people.people.map((p) => p.handle).toSorted(), ['admin', 'bruno', 'giulia'])
  assert.deepEqual(
    people.agents.filter((a) => a.acceptsAssignments).map((a) => a.handle),
    [review.handle]
  )
  await refused(ca, 'read_channel', { channel: second.path }, 'not_found')
  await team.as('admin').post('general', { text: 'Only for Internal' })
  const { messages: ownMessages } = await sa('read_channel', { channel: 'general' })
  assert.deepEqual(ownMessages, [])
  const message = {
    channel: 'general',
    text: 'Albatross, can you read the draft?',
    to: review.handle,
    idempotencyKey: 'qa1',
    attachments: [{ name: 'draft.txt', text: 'Only for Aurora' }],
  }
  await Array.fromAsync(['dev', other.handle, 'mario'], async (to) => {
    await refused(ca, 'post_message', { ...message, to }, 'invalid_recipient')
  })
  const posted = await ca('post_message', message)
  assert.ok(posted.message?.id, JSON.stringify(posted))
  const { id } = posted.message
  await refused(oa, 'read_thread', { id }, 'not_found')
  await refused(oa, 'read_attachment', { message: id, attachment: posted.message.attachments[0].id }, 'not_found')
  assert.doesNotMatch(JSON.stringify(await oa('search_messages', { text: 'Albatross' })), /Albatross|draft\b|giulia/u)
  assert.doesNotMatch(JSON.stringify(await oa('get_briefing')), /Albatross|draft\b|giulia/u)
  const taskArgs = {
    channel: 'general',
    text: 'Check the draft',
    assignTo: review.handle,
    expectedResult: 'Three notes',
    idempotencyKey: 'alpha-1',
  }
  await refused(ca, 'create_task', { ...taskArgs, assignTo: other.handle }, 'invalid_assignee')
  const { task: internal } = await sa('create_task', taskArgs)
  await refused(ca, 'cancel_task', { id: internal.id, reason: 'Not needed' }, 'task_not_owned')
  const { task: canceled } = await sa('cancel_task', { id: internal.id, reason: 'Not needed' })
  assert.equal(canceled.task.state, 'canceled')
  const create = await ca('create_task', taskArgs)
  assert.ok(create.task?.id, JSON.stringify(create))
  const task = create.task.id
  const createdAgain = await ca('create_task', taskArgs)
  assert.equal(createdAgain.task.id, task)
  await refused(ca, 'claim_task', { id: task }, 'task_assigned')
  const start = await sa('claim_task', { id: task })
  assert.equal(start.claimed, true, JSON.stringify(start))
  const { epoch } = start.claim
  await refused(sa, 'complete_task', { id: task, epoch: epoch + 1, result: 'wrong' }, 'claim_lost')
  const ask = { id: task, epoch, side: 'client', question: 'Do we include the beta news?', consequence: 'The team will read them.' }
  const hold = await sa('request_decision', ask)
  assert.equal(hold.decision?.decider, 'giulia', JSON.stringify(hold))
  assert.equal(hold.task.task.state, 'blocked')
  const heldAgain = await sa('request_decision', ask)
  assert.equal(heldAgain.decision.version, 1)
  await ca('reply', { id: task, text: 'I approve', idempotencyKey: 'yes' })
  await refused(ca, 'edit_message', { id: task, text: 'Yes' }, 'proposal_frozen')
  await refused(ca, 'label_message', { id: task, set: { priority: 'high' } }, 'proposal_frozen')
  await refused(sa, 'delete_message', { id: task }, 'forbidden')
  const blockedAt = { id: task, epoch: hold.task.task.epoch }
  await refused(ca, 'unblock_task', blockedAt, 'decision_pending')
  const { newestReply: after } = await ca('read_thread', { id: task })
  await refused(ca, 'unblock_task', { ...blockedAt, answer: 'Ok', after, idempotencyKey: 'ok' }, 'decision_pending')
  await refused(sa, 'unblock_task', blockedAt, 'decision_pending')
  await refused(ca, 'assign_task', { id: task, assignTo: 'admin' }, 'proposal_frozen')
  await refused(ca, 'set_task_needs', { id: task, needs: [] }, 'proposal_frozen')
  await refused(ca, 'reopen_task', { id: task }, 'task_not_failed')
  assert.equal(await taskState(task), 'blocked')
  const [first] = await decisionHistory(db, space.id, task)
  const human = await actorIn(customer, path)
  await Array.fromAsync([studio, guest], async (person) => {
    const actor = await actorIn(person, path)
    await assert.rejects(answerDecision(actor, first.id, 1, 'accept', ''), /contact/u)
  })
  await answerDecision(human, first.id, 1, 'revise', 'Which sections?')
  assert.equal(await taskState(task), 'blocked')
  const again = await sa('request_decision', { ...ask, epoch: hold.task.task.epoch, replaces: 1, question: 'Do I include section 3?' })
  assert.equal(again.decision?.version, 2, JSON.stringify(again))
  assert.equal(again.decision.requiresHuman, true)
  const repeated = await sa('request_decision', { ...ask, epoch: hold.task.task.epoch, replaces: 1, question: 'Do I include section 3?' })
  assert.equal(repeated.decision.version, 2)
  const { replies } = await team.thread(task)
  assert.equal(replies.filter((row) => row.text.includes('your decision is needed · v2')).length, 1)
  const [next] = await decisionHistory(db, space.id, task)
  await assert.rejects(answerDecision(human, first.id, 1, 'accept', ''))
  const failing = {
    ...human,
    board: {
      reply: async () => await Promise.reject(new Error('board offline')),
    },
  }
  const attempts = await Promise.allSettled(
    [1, 2].map(async () => await answerDecision(failing, next.id, 2, 'limit', 'Only stable features'))
  )
  assert.deepEqual(
    attempts.filter((r) => r.status === 'fulfilled').map((r) => r.value),
    ['answered']
  )
  assert.equal(await taskState(task), 'blocked')
  assert.equal(await deliverDecision(human, next.id), 'resumed')
  const read = await sa('read_thread', { id: task })
  assert.equal(read.decision.answer, 'Only stable features')
  assert.equal(read.replies.filter((r) => r.text.includes('Only stable features')).length, 1)
  const resume = await sa('claim_task', { id: task })
  assert.equal(resume.claimed, true, JSON.stringify(resume))
  const end = await sa('complete_task', { id: task, epoch: resume.claim.epoch, result: 'Three notes ready.' })
  assert.equal(end.task?.task?.state, 'completed', JSON.stringify(end))
  const { root } = await ca('read_thread', { id: task })
  assert.equal(root.task.result, 'Three notes ready.')
  await changeStatus(studio.userId, path, 'paused')
  await refused(ca, 'list_channels', {}, 'unauthorized')
  assert.equal(await openSession(customer, path), null)
  await changeStatus(studio.userId, path, 'active')
  await removeMember(studio.userId, path, customer.userId)
  await refused(ca, 'read_thread', { id: task }, 'unauthorized')
  await changeStatus(studio.userId, path, 'archived')
  await refused(sa, 'whoami', {}, 'unauthorized')
  const { space: otherSpace } = await oa('whoami')
  assert.equal(otherSpace.name, 'Borealis')
})

test('a client’s agent plans, schedules, edits and opens a public channel, and is refused what only the Team can do', async () => {
  const { openChannel } = await import('../channels/manage.ts')
  const { space, customer, studio, path } = await createPilot(db, 'Orion', 'lead', 'contact')
  await openChannel(space, 'internal-team', { userId: studio.userId, isPrivate: true })
  const { call, handle } = await connectIn(db, space, customer, 'orion')
  const reviewer = await connectIn(db, space, studio, 'proofreader')

  const plan = [
    { key: 'draft', text: 'Prepare the draft', assignTo: reviewer.handle },
    { text: 'Reread the draft', expectedResult: 'Three corrections', needs: ['draft'] },
  ]
  const { complete, tasks } = await call('plan_tasks', { channel: 'general', tasks: plan })
  assert.equal(complete, true)
  assert.deepEqual(
    tasks.map(({ task }) => [task.state, task.assignee]),
    [
      ['ready', reviewer.handle],
      ['waiting', null],
    ]
  )
  await team.as(studio.handle).schedule(path, { text: 'Draft: we ask for 12000', in: '1d' })
  const { schedule } = await call('schedule_message', { channel: 'general', text: 'Tomorrow the draft', in: '1d' })
  const { schedules } = await call('list_schedules')
  assert.deepEqual(ids(schedules), [schedule.id])
  const { canceled } = await call('cancel_schedule', { id: schedule.id })
  assert.equal(canceled, true)

  const written = await call('post_message', { channel: 'general', text: `Talking about it with @mario and @${reviewer.handle}` })
  assert.deepEqual(
    written.mentions.toSorted((a, b) => a.written.localeCompare(b.written)),
    [
      { written: '@mario', resolvedTo: null, candidates: [] },
      { written: `@${reviewer.handle}`, resolvedTo: reviewer.handle },
    ]
  )
  const { id } = written.message
  const { ok } = await call('edit_message', { id, text: 'I will talk about it tomorrow' })
  assert.equal(ok, true)
  await call('label_message', { id, set: { phase: 'draft' } })
  const { root } = await call('read_thread', { id })
  assert.deepEqual([root.text, root.author.mention, root.labels.phase], ['I will talk about it tomorrow', `@${handle}`, 'draft'])
  await refused(call, 'delete_message', { id: tasks[0].id, revision: 99 }, 'revision_conflict')
  await call('delete_message', { id })
  const { channel } = await call('create_channel', { name: 'proposals' })
  assert.deepEqual(channel, { name: 'proposals', private: false })
  const { channels } = await reviewer.call('list_channels')
  assert.ok(channels.some(({ name }) => name === 'proposals'))

  await refused(call, 'create_channel', { name: 'confidential', private: true }, 'forbidden')
  await refused(call, 'add_channel_member', { channel: 'internal-team', handle: customer.handle }, 'not_found')
  await refused(call, 'add_channel_member', { channel: 'proposals', handle: studio.handle }, 'not_found')
  await Array.fromAsync([customer.handle, handle], async (assignTo) => {
    await refused(call, 'create_task', { channel: 'general', text: 'Reread', assignTo }, 'invalid_assignee')
  })
})

test('listing the tools does not create an agent profile', async () => {
  const { authorizedRpc } = await import('../testing/mcp.mjs')
  const { grantAccess } = await import('../testing/workspace.mjs')
  const { mcpHandler } = await import('../mcp/server.ts')
  const { listIdentitiesOf } = await import('../mcp/identity.ts')
  const { space, customer } = await createPilot(db, 'Vega', 'sofia', 'irene')
  const rpc = await authorizedRpc(await grantAccess(db, customer.userId, 'vega-client', space.id), mcpHandler)
  const { tools } = await rpc('tools/list')
  assert.ok(tools.length)
  assert.deepEqual(await listIdentitiesOf(customer.userId), [])
})

const COPY = { channel: 'copy' }
const ids = (rows) => rows.map(({ id }) => id).toSorted()
const names = (rows) => rows.map(({ name }) => name)
const handles = ({ people, agents }) => new Set([...people, ...agents].map(({ handle }) => handle))

const onTheWeb = async (t, person, path) => {
  const { GET: download } = await import('../../app/api/files/route.ts')
  const { scopedBoard } = await import('../board/scope.ts')
  const { channelDirectory } = await import('../channels/directory.ts')
  const { changeInbox, followedChannels, inboxRows } = await import('../inbox/board.ts')
  const { readThread, searchMessages, threadPage } = await import('../messages/queries.ts')
  const { listSchedules } = await import('../messages/schedules.ts')
  const { postMessage, scheduleMessage } = await import('../messages/send.ts')
  const { taskList } = await import('../tasks/queries.ts')
  const session = await sessionOf(person, path)
  const { member, access } = session
  const copy = access.named('copy')
  const found = async (query) => {
    const { items } = await searchMessages(session, query)
    return ids(items)
  }
  return {
    handle: person.handle,
    write: async (channel, text, files = []) => await postMessage(session, { channel }, { id: randomUUID(), text, files }),
    schedule: async (text) => {
      await scheduleMessage(session, COPY, { text, files: [] }, { at: new Date(Date.now() + 86_400_000).toISOString() })
    },
    follow: async () => {
      await changeInbox(scopedBoard(access, member.handle, false, copy.path), { action: 'follow', channel: copy.path })
    },
    opens: async (id) => (await readThread(session, id)) !== null,
    file: async ({ id, attachments }) => {
      const query = new URLSearchParams({ message: id, file: attachments[0].id })
      const request = new Request(`http://localhost/api/files?${query}`)
      const response = await actingAs(t, person.userId, async () => await download(request, { params: Promise.resolve({}) }))
      return response.ok ? await response.text() : response.status
    },
    see: async () => {
      const { channels, everyone } = await channelDirectory(session)
      const { items: threads } = await threadPage(session, copy)
      const { items: inbox } = await inboxRows(session, 'all')
      const { items: tasks } = await taskList(session, {})
      const schedules = await listSchedules(session)
      return {
        channels: names(channels),
        people: handles(everyone),
        messages: ids(threads.map(({ root }) => root)),
        found: await found({ text: 'sundial' }),
        foundHere: await found({ text: 'sundial', channel: copy }),
        secret: await found({ text: 'comet' }),
        inbox: inbox.map(({ thread }) => thread).toSorted(),
        mentions: inbox.filter(({ reasons }) => reasons.includes('mention')).map(({ thread }) => thread),
        tasks: ids(tasks),
        follows: await followedChannels(session),
        schedules: schedules.map(({ channel, text }) => ({ channel, text })),
      }
    },
  }
}

const throughMcp = async (space, person) => {
  const { call, handle } = await connectIn(db, space, person, 'drafts')
  const roots = async (tool, args) => {
    const { threads } = await call(tool, args)
    return ids(threads.map(({ root }) => root))
  }
  return {
    handle,
    call,
    opens: async (id) => {
      const { error } = await call('read_thread', { id })
      return error?.code !== 'not_found'
    },
    file: async ({ id, attachments }) => {
      const { text, error } = await call('read_attachment', { message: id, attachment: attachments[0].id })
      return error?.code === 'not_found' ? 404 : text
    },
    nextAfter: async (id) => {
      const { event } = await call('wait_for_activity', { after: id, timeoutSeconds: 5 })
      return { channel: event.channel, id: event.message.id }
    },
    see: async () => {
      const { channels } = await call('list_channels')
      const { messages } = await call('read_channel', COPY)
      const { items: inbox } = await call('read_inbox')
      const { tasks } = await call('list_tasks')
      return {
        channels: names(channels),
        people: handles(await call('list_people')),
        messages: ids(messages),
        found: await roots('search_messages', { text: 'sundial' }),
        foundHere: await roots('search_messages', { text: 'sundial', ...COPY }),
        secret: await roots('search_messages', { text: 'comet' }),
        inbox: inbox.map(({ thread }) => thread).toSorted(),
        mentions: await roots('list_mentions'),
        tasks: ids(tasks),
      }
    },
  }
}

test('two spaces both have #copy, and neither sees the other', async (t) => {
  const { openChannel } = await import('../channels/manage.ts')
  const perseus = await createPilot(db, 'Perseus', 'rosa', 'clelia')
  const lyre = await createPilot(db, 'Lyre', 'tullio', 'ada')
  const rosa = perseus.studio
  await joinSpace(db, rosa.userId, lyre.space.id, 'team')
  const pilots = [
    { ...perseus, name: 'Perseus', foreigner: 'ada', team: ['rosa'] },
    { ...lyre, name: 'Lyre', foreigner: 'clelia', team: ['rosa', 'tullio'] },
  ]
  const places = await Array.fromAsync(pilots, async ({ name, space, path, customer, foreigner, team: staff }) => {
    await openChannel(space, 'copy', { userId: rosa.userId, isPrivate: false })
    await openChannel(space, 'confidential', { userId: rosa.userId, isPrivate: true })
    const both = await onTheWeb(t, rosa, path)
    const client = await onTheWeb(t, customer, path)
    const teamAgent = await throughMcp(space, rosa)
    const clientAgent = await throughMcp(space, customer)
    const people = new Set([...staff, client.handle, teamAgent.handle, clientAgent.handle])
    return { name, foreigner, people, both, client, teamAgent, clientAgent }
  })
  await Array.fromAsync(places, async ({ both, client }) => {
    await both.follow()
    await client.follow()
  })
  const messages = await Array.fromAsync(places, async ({ name, foreigner, client, teamAgent, clientAgent }) => {
    const text = `Sundial for ${name}: @rosa @${teamAgent.handle} @${clientAgent.handle} @${foreigner}`
    return await client.write('copy', text, [new File([`Only for ${name}`], 'draft.txt')])
  })
  const tasks = await Array.fromAsync(places, async ({ name, teamAgent, clientAgent }) => {
    const { task } = await clientAgent.call('create_task', {
      ...COPY,
      text: `Review the draft of ${name}`,
      expectedResult: 'Three notes',
      assignTo: teamAgent.handle,
      idempotencyKey: 'review',
    })
    return task
  })
  const secrets = await Array.fromAsync(places, async ({ name, both, client }) => {
    await both.schedule(`Tomorrow ${name}`)
    await client.schedule(`Tomorrow ${name}`)
    return await both.write('confidential', `Comet for ${name}`)
  })

  await Array.fromAsync(places.entries(), async ([index, { name, people, both, client, teamAgent, clientAgent }]) => {
    const [message, task, secret] = [messages[index], tasks[index], secrets[index]]
    const elsewhere = [messages, tasks, secrets].map((written) => written[1 - index])
    await Array.fromAsync([both, client, teamAgent, clientAgent], async (reader) => {
      const who = `${reader.handle} in ${name}`
      const inside = reader === both || reader === teamAgent
      const received = [
        { id: message.id, by: client },
        { id: task.id, by: clientAgent },
      ].filter(({ by }) => by !== reader)
      const onlyPeople = { follows: ['copy'], schedules: [{ channel: 'copy', text: `Tomorrow ${name}` }] }
      assert.deepEqual(
        await reader.see(),
        {
          channels: inside ? ['confidential', 'copy', 'general'] : ['copy', 'general'],
          people,
          messages: ids([message, task]),
          found: [message.id],
          foundHere: [message.id],
          secret: inside ? [secret.id] : [],
          inbox: ids(received),
          mentions: reader === client ? [] : [message.id],
          tasks: [task.id],
          ...(reader === both || reader === client ? onlyPeople : {}),
        },
        who
      )
      assert.deepEqual(await Promise.all([message, task, secret].map(async ({ id }) => await reader.opens(id))), [true, true, inside], who)
      assert.deepEqual(await Promise.all(elsewhere.map(async ({ id }) => await reader.opens(id))), [false, false, false], who)
      assert.equal(await reader.file(message), `Only for ${name}`, who)
      assert.equal(await reader.file(messages[1 - index]), reader === both ? `Only for ${places[1 - index].name}` : 404, who)
    })
    await Array.fromAsync([teamAgent, clientAgent], async ({ call, nextAfter }) => {
      assert.deepEqual(await nextAfter(message.id), { channel: 'copy', id: task.id })
      await refused(call, 'claim_task', { id: tasks[1 - index].id }, 'not_found')
    })
    const { items } = await team.as(client.handle).inbox.items({ limit: 10 })
    assert.deepEqual(
      items.map(({ thread }) => thread),
      [task.id]
    )
  })
  assert.equal(await sessionOf(perseus.customer, lyre.path), null)
  assert.equal(await sessionOf(lyre.customer, perseus.path), null)
})

test('a question and a formal decision meet in the same task, and only the answer of the contact resumes it', async (t) => {
  const { addToChannel, openChannel } = await import('../channels/manage.ts')
  const { sendDecision, taskWork } = await import('../tasks/actions.ts')
  const { decisionHistory } = await import('../tasks/decisions.ts')
  const { studio: giulia, space, customer: anna, path } = await createPilot(db, 'Lynx', 'giuliana', 'anna')
  const [luca, colleague] = [await addColleague(db, space, 'luca'), await addClient(db, space, 'pietro')]
  await openChannel(space, 'copy', { userId: anna.userId, isPrivate: false })
  const atlas = await connectIn(db, space, anna, 'atlas')
  const review = await connectIn(db, space, luca, 'review')

  const { task } = await atlas.call('create_task', {
    ...COPY,
    text: 'Check the notes for version 2.4',
    expectedResult: 'The corrections to make before publishing',
    assignTo: review.handle,
    idempotencyKey: 'note-2-4',
  })
  const { id } = task
  const claim = async () => {
    const { claim: taken } = await review.call('claim_task', { id })
    return taken.epoch
  }
  const { notification } = await review.call('block_task', { id, epoch: await claim(), question: 'Which of the two versions?' })
  assert.equal(notification.waitsFor, 'anna')
  const read = async (agent) => await agent.call('read_thread', { id })
  const asked = await read(atlas)
  const { epoch: stoppedAt } = asked.root.task
  const answered = await atlas.call('unblock_task', {
    id,
    epoch: stoppedAt,
    after: notification.reply,
    answer: 'The English version',
    idempotencyKey: 'which-version',
  })
  assert.equal(answered.outcome, 'unblocked')
  assert.equal(await taskState(id), 'ready')

  const { decision } = await review.call('request_decision', {
    id,
    epoch: await claim(),
    side: 'client',
    question: 'Can we include the beta news?',
    consequence: 'The notes cite a feature not yet announced.',
  })
  assert.equal(decision.decider, 'anna')
  await openChannel(space, 'lynx-team', { userId: luca.userId, isPrivate: true })
  await addToChannel(luca.userId, space, 'lynx-team', giulia.handle)
  const discussion = await onTheWeb(t, luca, path)
  const secret = await discussion.write('lynx-team', 'What do we answer Anna?')
  const [seenByAnna, seenByColleague] = [await onTheWeb(t, anna, path), await onTheWeb(t, colleague, path)]
  assert.equal(await seenByAnna.opens(secret.id), false)
  await refused(atlas.call, 'read_thread', { id: secret.id }, 'not_found')

  await team.as(colleague.handle).reply(id, 'Yes, go ahead')
  assert.equal(await seenByColleague.opens(id), true)
  const waiting = await read(atlas)
  const { epoch } = waiting.root.task
  const reply = { answer: 'Yes', after: waiting.newestReply, idempotencyKey: 'go-ahead' }
  await refused(atlas.call, 'unblock_task', { id, epoch, ...reply }, 'decision_pending')
  await Array.fromAsync([anna, giulia, colleague], async ({ userId }) => {
    const { ok } = await actingAs(t, userId, async () => await taskWork({ id, epoch, action: 'unblock' }))
    assert.equal(ok, false)
  })
  assert.equal(await taskState(id), 'blocked')

  const [{ id: record, version }] = await decisionHistory(db, space.id, id)
  const form = new FormData()
  form.set('choice', 'limit')
  form.set('detail', 'Only stable features')
  const answerAs = async ({ userId }) => await actingAs(t, userId, async () => await sendDecision({ id, decision: record, version }, form))
  const refusedAnswer = await answerAs(colleague)
  assert.equal(refusedAnswer.ok, false)
  assert.equal(await taskState(id), 'blocked')
  assert.deepEqual(await answerAs(anna), { ok: true, notice: 'Answer recorded. The task can resume.' })

  const resumed = await read(review)
  assert.equal(resumed.root.task.state, 'ready')
  assert.equal(resumed.root.expectedResult, 'The corrections to make before publishing')
  assert.deepEqual([resumed.decision.choice, resumed.decision.answer], ['limit', 'Only stable features'])
  await review.call('complete_task', { id, epoch: await claim(), result: 'Two corrections, without the beta news' })
  const done = await read(atlas)
  assert.deepEqual([done.root.task.state, done.root.task.result], ['completed', 'Two corrections, without the beta news'])
})
