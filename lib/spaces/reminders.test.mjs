import assert from 'node:assert/strict'
import { test } from 'node:test'

import { withLocalQueueBroker } from '../testing/environment.mjs'
import { captureMail } from '../testing/sign-in.mjs'
import { addColleague, createPilot } from '../testing/spaces.mjs'
import { makeRemindersDue } from '../testing/time.mjs'
import { joinChannel, leaveChannel, testWorkspace } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace()

test('a delayed reminder stays private, follows opt-in and rechecks the task and space at delivery', async (t) => {
  const mail = await captureMail(t)
  const { studio, space, customer, path } = await createPilot(db)
  const { humanActor } = await import('./actor.ts')
  const { assignRequest } = await import('./work.ts')
  const { askForDecision, claimTask } = await import('../tasks/commands.ts')
  const { queueReminder, deliverReminder, setReminders } = await import('./reminders.ts')
  const { queue, SPACE_REMINDER_TOPIC } = await import('../queue.ts')
  const { changeStatus } = await import('./manage.ts')
  const { answerDecision } = await import('../tasks/decision-answer.ts')
  const { decisionHistory } = await import('../tasks/decisions.ts')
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
    await askForDecision(recipient, root, {
      epoch,
      question: 'Pubblicare la prima pagina?',
      consequence: 'La vedranno tutti.',
      side: 'client',
    })
  }
  await hold(resolved)
  await hold(liveDecision)
  await setReminders(recipient, true)
  await queueReminder(space, task)
  assert.equal(jobs.length, 0)
  withLocalQueueBroker(t)
  await queueReminder(space, liveDecision)
  assert.equal(jobs.length, 0)
  await setReminders(actor, true)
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
  await makeRemindersDue(db)
  await Promise.all([deliver(0), deliver(0)])
  await deliver(0)
  const message = await mail.receive('admin@example.test')
  assert.match(message.text, new RegExp(`${path}/conversazione/${task}\\b`, 'u'))
  assert.doesNotMatch(message.text + message.html, /Faro|correzioni|giulia|Aurora/u)
  await setReminders(recipient, false)
  await deliver(1)
  await setReminders(recipient, true)
  await claim(withdrawn)
  await deliver(2)
  const [request] = await decisionHistory(db, space.id, resolved)
  await answerDecision(actor, request.id, request.version, 'accept', '')
  await deliver(3)
  await deliver(5)
  const decision = await mail.receive('giulia@example.test')
  assert.ok(decision.text.includes(liveDecision))
  assert.doesNotMatch(decision.text + decision.html, /Faro|Pubblicare|prima pagina|Aurora/u)
  const { message: reminded } = await team.thread(liveDecision)
  assert.deepEqual([reminded.task.state, reminded.task.blocked.kind], ['blocked', 'awaiting_approval'])
  const [{ status }] = await decisionHistory(db, space.id, liveDecision)
  assert.equal(status, 'waiting')
  await changeStatus(studio.userId, path, 'paused')
  await deliver(4)
  assert.equal(await mail.count(), 2)
  const { rowCount } = await db.$client.query('select 1 from space_reminder where "sentAt" is not null')
  assert.equal(rowCount, 2)
})

const remindedPilot = async (t, names) => {
  const mail = await captureMail(t)
  const { humanActor } = await import('./actor.ts')
  const { deliverReminder, setReminders } = await import('./reminders.ts')
  const { queue } = await import('../queue.ts')
  const pilot = await createPilot(db, ...names)
  const jobs = []
  t.mock.method(queue, 'send', (_topic, payload) => jobs.push(payload))
  withLocalQueueBroker(t)
  const wantsReminders = async (person) => {
    await setReminders(await humanActor(person, pilot.path), true)
  }
  return {
    ...pilot,
    mail,
    wantsReminders,
    planned: async (count) => {
      await t.waitFor(() => {
        assert.equal(jobs.length, count)
      })
    },
    deliverDue: async () => {
      await makeRemindersDue(db)
      await Array.fromAsync(jobs, deliverReminder)
    },
  }
}

const onTask = async (person, id, change, ...input) => {
  const { taskFor } = await import('../tasks/actor.ts')
  const { actor, root } = await taskFor(person, id)
  return await change(actor, root, ...input)
}

test('the reminder of a question goes to who must answer, and stops when the task resumes', async (t) => {
  const { askQuestion, claimTask, unblockTask } = await import('../tasks/commands.ts')
  const { studio, customer, path, mail, wantsReminders, planned, deliverDue } = await remindedPilot(t, ['Quarzo', 'noemi', 'saul'])
  await Array.fromAsync([studio, customer], wantsReminders)
  const ids = await Array.fromAsync(['waiting', 'answered', 'askedAgain'], async () => {
    const { task } = await team.as(customer.handle).tasks.create(path, { text: 'Correggi la brochure', noSync: true })
    return task.id
  })
  const ask = async (id, question) => {
    await onTask(studio, id, claimTask, 300)
    await onTask(studio, id, askQuestion, { question })
  }
  await Array.fromAsync(ids, async (id) => {
    await ask(id, 'Quale formato?')
  })
  await planned(3)
  const [waiting, answered, askedAgain] = ids
  await onTask(customer, answered, unblockTask)
  await onTask(customer, askedAgain, unblockTask)
  await ask(askedAgain, 'Quante copie?')
  await planned(4)

  await deliverDue()
  const reminders = await Array.fromAsync([waiting, askedAgain], async () => await mail.receive('saul@example.test'))
  const texts = reminders.map(({ text }) => text)
  assert.ok([waiting, askedAgain].every((id) => texts.some((text) => text.includes(id))))
  assert.doesNotMatch(reminders.map(({ text, html }) => text + html).join('\n'), /brochure|formato|copie|Quarzo/u)
  assert.equal(await mail.count(), 2)
})

test('the reminder of a question goes to the manager when the person it waited for leaves', async (t) => {
  const { removeMember } = await import('./manage.ts')
  const { askQuestion, claimTask } = await import('../tasks/commands.ts')
  const { studio, space, customer, path, mail, wantsReminders, planned, deliverDue } = await remindedPilot(t, ['Topazio', 'irma', 'ugo'])
  const colleague = await addColleague(db, space, 'pia')
  await Array.fromAsync([studio, customer], wantsReminders)
  const { task } = await team.as(customer.handle).tasks.create(path, { text: 'Correggi la brochure', noSync: true })
  await onTask(colleague, task.id, claimTask, 300)
  await onTask(colleague, task.id, askQuestion, { question: 'Quale formato?' })
  await planned(1)
  assert.equal(await removeMember(studio.userId, path, customer.userId), true)
  await planned(2)
  await deliverDue()
  const { text } = await mail.receive('irma@example.test')
  assert.ok(text.includes(task.id))
  assert.equal(await mail.count(), 1)
})

test('whoever left a private channel gets no reminder of its tasks', async (t) => {
  const { openChannel } = await import('../channels/manage.ts')
  const { askQuestion, assignTask, claimTask } = await import('../tasks/commands.ts')
  const { space, mail, wantsReminders, planned, deliverDue } = await remindedPilot(t, ['Rubino', 'carla', 'dora'])
  const [leaver, colleague] = [await addColleague(db, space, 'aldo'), await addColleague(db, space, 'bea')]
  await wantsReminders(leaver)
  const { channel } = await openChannel(space, 'riservato', { userId: colleague.userId, isPrivate: true })
  await joinChannel(db, channel.path, leaver.userId)
  const { task: assigned } = await team.as('bea').tasks.create(channel.path, { text: 'Rileggi', noSync: true })
  await onTask(colleague, assigned.id, assignTask, 'aldo')
  const { task: asked } = await team.as('aldo').tasks.create(channel.path, { text: 'Scrivi', noSync: true })
  await onTask(colleague, asked.id, claimTask, 300)
  await onTask(colleague, asked.id, askQuestion, { question: 'Per quando?' })
  await planned(2)

  await leaveChannel(db, channel.path, leaver.userId)
  await deliverDue()
  assert.equal(await mail.count(), 0)
  await joinChannel(db, channel.path, leaver.userId)
  await deliverDue()
  assert.equal(await mail.count(), 2)
})
