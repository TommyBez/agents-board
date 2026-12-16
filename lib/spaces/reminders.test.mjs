import { test } from 'node:test'
import assert from 'node:assert/strict'
import { testWorkspace } from '../testing/workspace.mjs'
import { captureMail } from '../testing/sign-in.mjs'
import { createPilot } from '../testing/spaces.mjs'

const { db, team, skip } = await testWorkspace()

test('a delayed reminder stays private, follows opt-in and rechecks the task and space at delivery', { skip }, async (t) => {
  const mail = await captureMail(t)
  const { studio, space, customer, path } = await createPilot(db)
  const { humanActor } = await import('./actor.ts')
  const { postToSpace, workOnRequest } = await import('./work.ts')
  const { queueReminder, deliverReminder } = await import('./reminders.ts')
  const { eventQueue } = await import('../mcp/events/queue.ts')
  const { changeStatus } = await import('./manage.ts')
  const { answerDecision, decisionHistory } = await import('./decisions.ts')
  const actor = await humanActor(customer, path)
  const recipient = await humanActor(studio, path)
  const jobs = []
  t.mock.method(eventQueue, 'send', async (topic, payload, options) => jobs.push({ topic, payload, options }))
  const create = async (key) => {
    const url = await postToSpace(actor, {
      key,
      type: 'assign',
      text: 'Bozza del progetto Faro',
      to: studio.handle,
      expected: 'Tre correzioni',
      files: [],
    })
    return new URL(url, 'http://localhost:3000').searchParams.get('thread')
  }
  const task = await create('draft-today')
  const optedOut = await create('opted-out')
  const withdrawn = await create('withdrawn')
  const resolved = await create('resolved')
  const paused = await create('paused-1')
  const liveDecision = await create('decision')
  const hold = async (id) => {
    const action = async (action, note = '', consequence = '') =>
      workOnRequest(recipient, { task: id, action, epoch: (await team.thread(id)).message.task.epoch, note, side: 'client', consequence })
    await action('claim')
    await action('ask', 'Pubblicare la prima pagina?', 'La vedranno tutti.')
  }
  await hold(resolved)
  await hold(liveDecision)
  await db.query('update member set reminders=true where "organizationId"=$1 and "userId"=$2', [space.id, studio.userId])
  await queueReminder(space, task)
  assert.equal(jobs.length, 0)
  Object.assign(process.env, {
    NODE_ENV: 'development',
    VERCEL_CLI_VERSION: '69.0.0',
    VERCEL_QUEUE_BASE_URL: 'http://127.0.0.1:3592',
    VERCEL_QUEUE_TOKEN: 'local-test',
  })
  await queueReminder(space, liveDecision)
  assert.equal(jobs.length, 0)
  await db.query('update member set reminders=true where "organizationId"=$1', [space.id])
  for (const id of [task, optedOut, withdrawn, resolved, paused, liveDecision]) await queueReminder(space, id)
  assert.equal(jobs.length, 6)
  assert.equal(jobs[0].topic, 't-board-space-reminder')
  assert.equal(jobs[0].options.delaySeconds, 86400)
  assert.doesNotMatch(JSON.stringify(jobs.map((job) => job.payload)), /admin|giulia|Faro|example.test|Aurora|space-/)
  const deliver = (i) => deliverReminder(jobs[i].payload)
  await deliver(0)
  await deliverReminder('invalid')
  assert.equal(await mail.count(), 0)
  await db.query(`update space_reminder set "createdAt"=now()-interval '25 hours'`)
  await Promise.all([deliver(0), deliver(0)])
  await deliver(0)
  const message = await mail.receive('admin@example.test')
  assert.match(message.text, new RegExp(path + '[?]thread=' + task))
  assert.doesNotMatch(message.text + message.html, /Faro|correzioni|giulia|Aurora/)
  await db.query('update member set reminders=false where "organizationId"=$1 and "userId"=$2', [space.id, studio.userId])
  await deliver(1)
  await db.query('update member set reminders=true where "organizationId"=$1', [space.id])
  await workOnRequest(recipient, { task: withdrawn, action: 'claim', note: '', epoch: (await team.thread(withdrawn)).message.task.epoch })
  await deliver(2)
  const [request] = await decisionHistory(space.id, resolved)
  await answerDecision(actor, request.id, request.version, 'accept', '')
  await deliver(3)
  await deliver(5)
  const decision = await mail.receive('giulia@example.test')
  assert.ok(decision.text.includes(liveDecision))
  assert.doesNotMatch(decision.text + decision.html, /Faro|Pubblicare|prima pagina|Aurora/)
  await changeStatus(studio.userId, path, 'paused')
  await deliver(4)
  assert.equal(await mail.count(), 2)
  assert.equal((await db.query('select 1 from space_reminder where "sentAt" is not null')).rowCount, 2)
})
