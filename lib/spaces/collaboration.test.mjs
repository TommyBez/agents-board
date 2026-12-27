import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { actingAs } from '../testing/actions.mjs'
import { actorIn, addClient, addColleague, connectIn, createPilot } from '../testing/spaces.mjs'
import { expireDeliveryCheck } from '../testing/time.mjs'
import { joinSpace, sessionOf, testWorkspace } from '../testing/workspace.mjs'
import { INTERNAL } from './identity.ts'

const { db, team } = await testWorkspace({ sharedBoard: true })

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
  const { channelAccess, INTERNAL_SCOPE } = await import('../channels/visibility.ts')
  const { openSession } = await import('./session.ts')
  const { studio, space, customer, path } = await createPilot(db)
  const guest = await addClient(db, space, 'bruno')
  const second = await createPilot(db, 'Boreale', 'mario', 'alba')
  const atlas = await connectIn(db, space, customer, 'atlante')
  const review = await connectIn(db, space, studio, 'revisione')
  const other = await connectIn(db, second.space, second.customer, 'atlante')
  const ca = atlas.call
  const sa = review.call
  const oa = other.call
  const { beginCheck } = await import('../connections/receipt.ts')
  const observer = await connectIn(db, space, guest, 'osservatore', ['board:read'])
  assert.equal(observer.me.canWrite, false)
  assert.equal(await beginCheck(studio.userId, observer.clientId), false)
  assert.equal(await beginCheck(guest.userId, observer.clientId), true)
  const { deliveryCheck } = await observer.call('whoami')
  assert.ok(deliveryCheck.checkId)
  const observerBriefing = await observer.call('get_briefing')
  assert.equal(observerBriefing.deliveryCheck.checkId, deliveryCheck.checkId)
  const clientBriefing = await ca('get_briefing')
  assert.equal(clientBriefing.deliveryCheck, undefined)
  const confirm = { checkId: deliveryCheck.checkId }
  await Array.fromAsync([ca, sa, oa], async (otherCall) => {
    await refused(otherCall, 'confirm_receipt', confirm, 'invalid_request')
  })
  const receipt = await observer.call('confirm_receipt', confirm)
  assert.equal(receipt.confirmed, true)
  const repeatedReceipt = await observer.call('confirm_receipt', confirm)
  assert.equal(repeatedReceipt.confirmed, true)
  const confirmedObserver = await observer.call('whoami')
  assert.equal(confirmedObserver.deliveryCheck, undefined)
  assert.equal(await beginCheck(guest.userId, observer.clientId), true)
  await refused(observer.call, 'confirm_receipt', confirm, 'invalid_request')
  const { deliveryCheck: secondCheck } = await observer.call('whoami')
  await expireDeliveryCheck(db, observer.clientId)
  await refused(observer.call, 'confirm_receipt', { checkId: secondCheck.checkId }, 'invalid_request')
  const unwritable = { as: 'osservatore', channel: 'generale', text: 'Cannot write', to: studio.handle, idempotencyKey: 'read-only' }
  const denied = await observer.send('tools/call', { name: 'post_message', arguments: unwritable })
  assert.equal(denied.status, 403)
  assert.match(await denied.text(), /insufficient_scope/u)
  const { threads } = await team.threads({ channel: path })
  assert.equal(threads.length, 0)
  const { allowed } = await channelAccess(db, customer.userId, INTERNAL_SCOPE)
  assert.equal(allowed.size, 0)
  assert.equal(await bindConnection(studio.userId, review.clientId, { spaceId: INTERNAL, purpose: 'Bozze' }), false)
  const { channels } = await ca('list_channels')
  assert.deepEqual(
    channels.map((c) => c.name),
    ['generale']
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
  await team.as('admin').post('generale', { text: 'Solo per Interno' })
  const { messages: ownMessages } = await sa('read_channel', { channel: 'generale' })
  assert.deepEqual(ownMessages, [])
  const message = {
    channel: 'generale',
    text: 'Albatros, puoi leggere la bozza?',
    to: review.handle,
    idempotencyKey: 'qa1',
    attachments: [{ name: 'bozza.txt', text: 'Solo per Aurora' }],
  }
  await Array.fromAsync(['dev', other.handle, 'mario'], async (to) => {
    await refused(ca, 'post_message', { ...message, to }, 'invalid_recipient')
  })
  const posted = await ca('post_message', message)
  assert.ok(posted.message?.id, JSON.stringify(posted))
  const { id } = posted.message
  await refused(oa, 'read_thread', { id }, 'not_found')
  await refused(oa, 'read_attachment', { message: id, attachment: posted.message.attachments[0].id }, 'not_found')
  assert.doesNotMatch(JSON.stringify(await oa('search_messages', { text: 'Albatros' })), /Albatros|bozza|giulia/u)
  assert.doesNotMatch(JSON.stringify(await oa('get_briefing')), /Albatros|bozza|giulia/u)
  const taskArgs = {
    channel: 'generale',
    text: 'Controlla la bozza',
    assignTo: review.handle,
    expectedResult: 'Tre note',
    idempotencyKey: 'alpha-1',
  }
  await refused(ca, 'create_task', { ...taskArgs, assignTo: other.handle }, 'invalid_assignee')
  const { task: internal } = await sa('create_task', taskArgs)
  await refused(ca, 'cancel_task', { id: internal.id, reason: 'Non serve' }, 'task_not_owned')
  const { task: canceled } = await sa('cancel_task', { id: internal.id, reason: 'Non serve' })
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
  const ask = { id: task, epoch, side: 'client', question: 'Includiamo le novità beta?', consequence: 'Il team le leggerà.' }
  const hold = await sa('request_decision', ask)
  assert.equal(hold.decision?.decider, 'giulia', JSON.stringify(hold))
  assert.equal(hold.task.task.state, 'blocked')
  const heldAgain = await sa('request_decision', ask)
  assert.equal(heldAgain.decision.version, 1)
  await ca('reply', { id: task, text: 'Approvo', idempotencyKey: 'yes' })
  await refused(ca, 'edit_message', { id: task, text: 'Sì' }, 'proposal_frozen')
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
    await assert.rejects(answerDecision(actor, first.id, 1, 'accept', ''), /referente/u)
  })
  await answerDecision(human, first.id, 1, 'revise', 'Quali sezioni?')
  assert.equal(await taskState(task), 'blocked')
  const again = await sa('request_decision', { ...ask, epoch: hold.task.task.epoch, replaces: 1, question: 'Includo la sezione 3?' })
  assert.equal(again.decision?.version, 2, JSON.stringify(again))
  assert.equal(again.decision.requiresHuman, true)
  const repeated = await sa('request_decision', { ...ask, epoch: hold.task.task.epoch, replaces: 1, question: 'Includo la sezione 3?' })
  assert.equal(repeated.decision.version, 2)
  const { replies } = await team.thread(task)
  assert.equal(replies.filter((row) => row.text.includes('serve la tua decisione · v2')).length, 1)
  const [next] = await decisionHistory(db, space.id, task)
  await assert.rejects(answerDecision(human, first.id, 1, 'accept', ''))
  const failing = {
    ...human,
    board: {
      reply: async () => await Promise.reject(new Error('board offline')),
    },
  }
  const attempts = await Promise.allSettled(
    [1, 2].map(async () => await answerDecision(failing, next.id, 2, 'limit', 'Solo funzioni stabili'))
  )
  assert.deepEqual(
    attempts.filter((r) => r.status === 'fulfilled').map((r) => r.value),
    ['answered']
  )
  assert.equal(await taskState(task), 'blocked')
  assert.equal(await deliverDecision(human, next.id), 'resumed')
  const read = await sa('read_thread', { id: task })
  assert.equal(read.decision.answer, 'Solo funzioni stabili')
  assert.equal(read.replies.filter((r) => r.text.includes('Solo funzioni stabili')).length, 1)
  const resume = await sa('claim_task', { id: task })
  assert.equal(resume.claimed, true, JSON.stringify(resume))
  const end = await sa('complete_task', { id: task, epoch: resume.claim.epoch, result: 'Tre note pronte.' })
  assert.equal(end.task?.task?.state, 'completed', JSON.stringify(end))
  const { root } = await ca('read_thread', { id: task })
  assert.equal(root.task.result, 'Tre note pronte.')
  await changeStatus(studio.userId, path, 'paused')
  await refused(ca, 'list_channels', {}, 'unauthorized')
  assert.equal(await openSession(customer, path), null)
  await changeStatus(studio.userId, path, 'active')
  await removeMember(studio.userId, path, customer.userId)
  await refused(ca, 'read_thread', { id: task }, 'unauthorized')
  await changeStatus(studio.userId, path, 'archived')
  await refused(sa, 'whoami', {}, 'unauthorized')
  const { space: otherSpace } = await oa('whoami')
  assert.equal(otherSpace.name, 'Boreale')
})

test('a client’s agent plans, schedules, edits and opens a public channel, and is refused what only the Team can do', async () => {
  const { openChannel } = await import('../channels/manage.ts')
  const { space, customer, studio, path } = await createPilot(db, 'Orione', 'responsabile', 'contatto')
  await openChannel(space, 'interna', { userId: studio.userId, isPrivate: true })
  const { call, handle } = await connectIn(db, space, customer, 'orione')
  const reviewer = await connectIn(db, space, studio, 'correttore')

  const plan = [
    { key: 'bozza', text: 'Prepara la bozza', assignTo: reviewer.handle },
    { text: 'Rileggi la bozza', expectedResult: 'Tre correzioni', needs: ['bozza'] },
  ]
  const { complete, tasks } = await call('plan_tasks', { channel: 'generale', tasks: plan })
  assert.equal(complete, true)
  assert.deepEqual(
    tasks.map(({ task }) => [task.state, task.assignee]),
    [
      ['ready', reviewer.handle],
      ['waiting', null],
    ]
  )
  await team.as(studio.handle).schedule(path, { text: 'Bozza: chiediamo 12000', in: '1d' })
  const { schedule } = await call('schedule_message', { channel: 'generale', text: 'Domani la bozza', in: '1d' })
  const { schedules } = await call('list_schedules')
  assert.deepEqual(ids(schedules), [schedule.id])
  const { canceled } = await call('cancel_schedule', { id: schedule.id })
  assert.equal(canceled, true)

  const written = await call('post_message', { channel: 'generale', text: `Ne parlo con @mario e @${reviewer.handle}` })
  assert.deepEqual(
    written.mentions.toSorted((a, b) => a.written.localeCompare(b.written)),
    [
      { written: `@${reviewer.handle}`, resolvedTo: reviewer.handle },
      { written: '@mario', resolvedTo: null, candidates: [] },
    ]
  )
  const { id } = written.message
  const { ok } = await call('edit_message', { id, text: 'Ne parlo domani' })
  assert.equal(ok, true)
  await call('label_message', { id, set: { fase: 'bozza' } })
  const { root } = await call('read_thread', { id })
  assert.deepEqual([root.text, root.author.mention, root.labels.fase], ['Ne parlo domani', `@${handle}`, 'bozza'])
  await refused(call, 'delete_message', { id: tasks[0].id, revision: 99 }, 'revision_conflict')
  await call('delete_message', { id })
  const { channel } = await call('create_channel', { name: 'proposte' })
  assert.deepEqual(channel, { name: 'proposte', private: false })
  const { channels } = await reviewer.call('list_channels')
  assert.ok(channels.some(({ name }) => name === 'proposte'))

  await refused(call, 'create_channel', { name: 'riservata', private: true }, 'forbidden')
  await refused(call, 'add_channel_member', { channel: 'interna', handle: customer.handle }, 'not_found')
  await refused(call, 'add_channel_member', { channel: 'proposte', handle: studio.handle }, 'not_found')
  await Array.fromAsync([customer.handle, handle], async (assignTo) => {
    await refused(call, 'create_task', { channel: 'generale', text: 'Rileggi', assignTo }, 'invalid_assignee')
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

const TESTI = { channel: 'testi' }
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
  const testi = access.named('testi')
  const found = async (query) => {
    const { items } = await searchMessages(session, query)
    return ids(items)
  }
  return {
    handle: person.handle,
    write: async (channel, text, files = []) => await postMessage(session, { channel }, { id: randomUUID(), text, files }),
    schedule: async (text) => {
      await scheduleMessage(session, TESTI, { text, files: [] }, { at: new Date(Date.now() + 86_400_000).toISOString() })
    },
    follow: async () => {
      await changeInbox(scopedBoard(access, member.handle, false, testi.path), { action: 'follow', channel: testi.path })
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
      const { items: threads } = await threadPage(session, testi)
      const { items: inbox } = await inboxRows(session, 'all')
      const { items: tasks } = await taskList(session, {})
      const schedules = await listSchedules(session)
      return {
        channels: names(channels),
        people: handles(everyone),
        messages: ids(threads.map(({ root }) => root)),
        found: await found({ text: 'meridiana' }),
        foundHere: await found({ text: 'meridiana', channel: testi }),
        secret: await found({ text: 'cometa' }),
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
  const { call, handle } = await connectIn(db, space, person, 'bozze')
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
      const { messages } = await call('read_channel', TESTI)
      const { items: inbox } = await call('read_inbox')
      const { tasks } = await call('list_tasks')
      return {
        channels: names(channels),
        people: handles(await call('list_people')),
        messages: ids(messages),
        found: await roots('search_messages', { text: 'meridiana' }),
        foundHere: await roots('search_messages', { text: 'meridiana', ...TESTI }),
        secret: await roots('search_messages', { text: 'cometa' }),
        inbox: inbox.map(({ thread }) => thread).toSorted(),
        mentions: await roots('list_mentions'),
        tasks: ids(tasks),
      }
    },
  }
}

test('two spaces both have #testi, and neither sees the other', async (t) => {
  const { openChannel } = await import('../channels/manage.ts')
  const perseo = await createPilot(db, 'Perseo', 'rosa', 'clelia')
  const lira = await createPilot(db, 'Lira', 'tullio', 'ada')
  const rosa = perseo.studio
  await joinSpace(db, rosa.userId, lira.space.id, 'team')
  const pilots = [
    { ...perseo, name: 'Perseo', foreigner: 'ada', team: ['rosa'] },
    { ...lira, name: 'Lira', foreigner: 'clelia', team: ['rosa', 'tullio'] },
  ]
  const places = await Array.fromAsync(pilots, async ({ name, space, path, customer, foreigner, team: staff }) => {
    await openChannel(space, 'testi', { userId: rosa.userId, isPrivate: false })
    await openChannel(space, 'riservato', { userId: rosa.userId, isPrivate: true })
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
    const text = `Meridiana per ${name}: @rosa @${teamAgent.handle} @${clientAgent.handle} @${foreigner}`
    return await client.write('testi', text, [new File([`Solo per ${name}`], 'bozza.txt')])
  })
  const tasks = await Array.fromAsync(places, async ({ name, teamAgent, clientAgent }) => {
    const { task } = await clientAgent.call('create_task', {
      ...TESTI,
      text: `Rivedi la bozza di ${name}`,
      expectedResult: 'Tre note',
      assignTo: teamAgent.handle,
      idempotencyKey: 'revisione',
    })
    return task
  })
  const secrets = await Array.fromAsync(places, async ({ name, both, client }) => {
    await both.schedule(`Domani ${name}`)
    await client.schedule(`Domani ${name}`)
    return await both.write('riservato', `Cometa per ${name}`)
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
      const onlyPeople = { follows: ['testi'], schedules: [{ channel: 'testi', text: `Domani ${name}` }] }
      assert.deepEqual(
        await reader.see(),
        {
          channels: inside ? ['generale', 'riservato', 'testi'] : ['generale', 'testi'],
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
      assert.equal(await reader.file(message), `Solo per ${name}`, who)
      assert.equal(await reader.file(messages[1 - index]), reader === both ? `Solo per ${places[1 - index].name}` : 404, who)
    })
    await Array.fromAsync([teamAgent, clientAgent], async ({ call, nextAfter }) => {
      assert.deepEqual(await nextAfter(message.id), { channel: 'testi', id: task.id })
      await refused(call, 'claim_task', { id: tasks[1 - index].id }, 'not_found')
    })
    const { items } = await team.as(client.handle).inbox.items({ limit: 10 })
    assert.deepEqual(
      items.map(({ thread }) => thread),
      [task.id]
    )
  })
  assert.equal(await sessionOf(perseo.customer, lira.path), null)
  assert.equal(await sessionOf(lira.customer, perseo.path), null)
})

test('a question and a formal decision meet in the same task, and only the answer of the referente resumes it', async (t) => {
  const { addToChannel, openChannel } = await import('../channels/manage.ts')
  const { sendDecision, taskWork } = await import('../tasks/actions.ts')
  const { decisionHistory } = await import('../tasks/decisions.ts')
  const { studio: giulia, space, customer: anna, path } = await createPilot(db, 'Lince', 'giuliana', 'anna')
  const [luca, colleague] = [await addColleague(db, space, 'luca'), await addClient(db, space, 'pietro')]
  await openChannel(space, 'testi', { userId: anna.userId, isPrivate: false })
  const atlante = await connectIn(db, space, anna, 'atlante')
  const revisione = await connectIn(db, space, luca, 'revisione')

  const { task } = await atlante.call('create_task', {
    ...TESTI,
    text: 'Controlla le note della versione 2.4',
    expectedResult: 'Le correzioni da fare prima di pubblicare',
    assignTo: revisione.handle,
    idempotencyKey: 'note-2-4',
  })
  const { id } = task
  const claim = async () => {
    const { claim: taken } = await revisione.call('claim_task', { id })
    return taken.epoch
  }
  const { notification } = await revisione.call('block_task', { id, epoch: await claim(), question: 'Quale delle due versioni?' })
  assert.equal(notification.waitsFor, 'anna')
  const read = async (agent) => await agent.call('read_thread', { id })
  const asked = await read(atlante)
  const { epoch: stoppedAt } = asked.root.task
  const answered = await atlante.call('unblock_task', {
    id,
    epoch: stoppedAt,
    after: notification.reply,
    answer: 'La versione in inglese',
    idempotencyKey: 'quale-versione',
  })
  assert.equal(answered.outcome, 'unblocked')
  assert.equal(await taskState(id), 'ready')

  const { decision } = await revisione.call('request_decision', {
    id,
    epoch: await claim(),
    side: 'client',
    question: 'Possiamo includere le novità beta?',
    consequence: 'Le note citano una funzione non ancora annunciata.',
  })
  assert.equal(decision.decider, 'anna')
  await openChannel(space, 'lince-team', { userId: luca.userId, isPrivate: true })
  await addToChannel(luca.userId, space, 'lince-team', giulia.handle)
  const discussion = await onTheWeb(t, luca, path)
  const secret = await discussion.write('lince-team', 'Che cosa rispondiamo ad Anna?')
  const [seenByAnna, seenByColleague] = [await onTheWeb(t, anna, path), await onTheWeb(t, colleague, path)]
  assert.equal(await seenByAnna.opens(secret.id), false)
  await refused(atlante.call, 'read_thread', { id: secret.id }, 'not_found')

  await team.as(colleague.handle).reply(id, 'Sì, procedete')
  assert.equal(await seenByColleague.opens(id), true)
  const waiting = await read(atlante)
  const { epoch } = waiting.root.task
  const reply = { answer: 'Sì', after: waiting.newestReply, idempotencyKey: 'procedete' }
  await refused(atlante.call, 'unblock_task', { id, epoch, ...reply }, 'decision_pending')
  await Array.fromAsync([anna, giulia, colleague], async ({ userId }) => {
    const { ok } = await actingAs(t, userId, async () => await taskWork({ id, epoch, action: 'unblock' }))
    assert.equal(ok, false)
  })
  assert.equal(await taskState(id), 'blocked')

  const [{ id: record, version }] = await decisionHistory(db, space.id, id)
  const form = new FormData()
  form.set('choice', 'limit')
  form.set('detail', 'Solo funzioni stabili')
  const answerAs = async ({ userId }) => await actingAs(t, userId, async () => await sendDecision({ id, decision: record, version }, form))
  const refusedAnswer = await answerAs(colleague)
  assert.equal(refusedAnswer.ok, false)
  assert.equal(await taskState(id), 'blocked')
  assert.deepEqual(await answerAs(anna), { ok: true, notice: 'Risposta registrata. Il task può ripartire.' })

  const resumed = await read(revisione)
  assert.equal(resumed.root.task.state, 'ready')
  assert.equal(resumed.root.expectedResult, 'Le correzioni da fare prima di pubblicare')
  assert.deepEqual([resumed.decision.choice, resumed.decision.answer], ['limit', 'Solo funzioni stabili'])
  await revisione.call('complete_task', { id, epoch: await claim(), result: 'Due correzioni, senza le novità beta' })
  const done = await read(atlante)
  assert.deepEqual([done.root.task.state, done.root.task.result], ['completed', 'Due correzioni, senza le novità beta'])
})
