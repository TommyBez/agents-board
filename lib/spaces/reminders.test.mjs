import assert from 'node:assert/strict'
import { test } from 'node:test'

import { withLocalQueueBroker } from '../testing/environment.mjs'
import { captureMail } from '../testing/sign-in.mjs'
import { createPilot } from '../testing/spaces.mjs'
import { testWorkspace } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace()

test('a delayed reminder stays private, follows opt-in and rechecks the task and space at delivery', async (t) => {
  const mail = await captureMail(t)
  const { studio, space, customer, path } = await createPilot(db)
  const { humanActor } = await import('./actor.ts')
  const { assignRequest } = await import('./work.ts')
  const { claimTask } = await import('../tasks/commands.ts')
  const { queueReminder, deliverReminder } = await import('./reminders.ts')
  const { queue, SPACE_REMINDER_TOPIC } = await import('../queue.ts')
  const { changeStatus } = await import('./manage.ts')
  const { answerDecision, decisionHistory, requestDecision } = await import('./decisions.ts')
  const actor = await humanActor(customer, path)
  const recipient = await humanActor(studio, path)
  const jobs = []
  t.mock.method(queue, 'send', (topic, payload, options) => jobs.push({ topic, payload, options }))
  const create = async (key) => {
    const url = await assignRequest(actor, {
      clientId: key,
      text: 'Bozza del progetto Faro',
      to: studio.handle,
      expected: 'Tre correzioni',
      project: '',
      due: '',
      files: [],
    })
    return decodeURIComponent(new URL(url, 'http://localhost:3000').pathname.split('/').at(-1))
  }
  const task = await create('draft-today')
  const optedOut = await create('opted-out')
  const withdrawn = await create('withdrawn')
  const resolved = await create('resolved')
  const paused = await create('paused-1')
  const liveDecision = await create('decision')
  const claim = async (id) => {
    const { message: ready } = await team.thread(id)
    return await claimTask(recipient, ready, 300)
  }
  const hold = async (id) => {
    const { task: root, epoch } = await claim(id)
    await requestDecision(recipient, root, {
      epoch,
      question: 'Pubblicare la prima pagina?',
      consequence: 'La vedranno tutti.',
      side: 'client',
    })
  }
  await hold(resolved)
  await hold(liveDecision)
  await db.query('update member set reminders=true where "organizationId"=$1 and "userId"=$2', [space.id, studio.userId])
  await queueReminder(space, task)
  assert.equal(jobs.length, 0)
  withLocalQueueBroker(t)
  await queueReminder(space, liveDecision)
  assert.equal(jobs.length, 0)
  await db.query('update member set reminders=true where "organizationId"=$1', [space.id])
  await Array.fromAsync([task, optedOut, withdrawn, resolved, paused, liveDecision], async (id) => {
    await queueReminder(space, id)
  })
  assert.equal(jobs.length, 6)
  assert.equal(jobs[0].topic, SPACE_REMINDER_TOPIC)
  assert.equal(jobs[0].options.delaySeconds, 86_400)
  assert.doesNotMatch(JSON.stringify(jobs.map((job) => job.payload)), /admin|giulia|Faro|example.test|Aurora|space-/u)
  const deliver = async (i) => {
    await deliverReminder(jobs[i].payload)
  }
  await deliver(0)
  await deliverReminder('invalid')
  assert.equal(await mail.count(), 0)
  await db.query(`update space_reminder set "createdAt"=now()-interval '25 hours'`)
  await Promise.all([deliver(0), deliver(0)])
  await deliver(0)
  const message = await mail.receive('admin@example.test')
  assert.match(message.text, new RegExp(`${path}/conversazione/${task}\\b`, 'u'))
  assert.doesNotMatch(message.text + message.html, /Faro|correzioni|giulia|Aurora/u)
  await db.query('update member set reminders=false where "organizationId"=$1 and "userId"=$2', [space.id, studio.userId])
  await deliver(1)
  await db.query('update member set reminders=true where "organizationId"=$1', [space.id])
  await claim(withdrawn)
  await deliver(2)
  const [request] = await decisionHistory(space.id, resolved)
  await answerDecision(actor, request.id, request.version, 'accept', '')
  await deliver(3)
  await deliver(5)
  const decision = await mail.receive('giulia@example.test')
  assert.ok(decision.text.includes(liveDecision))
  assert.doesNotMatch(decision.text + decision.html, /Faro|Pubblicare|prima pagina|Aurora/u)
  await changeStatus(studio.userId, path, 'paused')
  await deliver(4)
  assert.equal(await mail.count(), 2)
  const { rowCount } = await db.query('select 1 from space_reminder where "sentAt" is not null')
  assert.equal(rowCount, 2)
})
