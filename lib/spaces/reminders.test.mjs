import assert from 'node:assert/strict'
import { test } from 'node:test'

import { actingAs } from '../testing/actions.mjs'
import { withLocalQueueBroker } from '../testing/environment.mjs'
import { captureMail } from '../testing/sign-in.mjs'
import { actorIn, addColleague, assignNew, createPilot } from '../testing/spaces.mjs'
import { makeRemindersDue } from '../testing/time.mjs'
import { createMember, joinChannel, leaveChannel, sessionOf, testWorkspace } from '../testing/workspace.mjs'
import { INTERNAL } from './identity.ts'
import { setLevel } from './internal-agents.ts'

const { db, team } = await testWorkspace()

test('profile reminder preferences affect only the selected space and member', async (t) => {
  const { setEmailReminders } = await import('./actions.ts')
  const { openSpaces } = await import('./access.ts')
  const { space, path, studio, customer } = await createPilot(db, 'Coral', 'elio', 'ida')
  const colleague = await addColleague(db, space, 'bruna')
  const enabledSpaces = async ({ userId }) => {
    const spaces = await openSpaces(db, userId)
    return spaces.filter((entry) => entry.reminders).map((entry) => entry.path)
  }
  const toggle = async (person, target, enabled) => {
    const result = await actingAs(t, person.userId, async () => await setEmailReminders({ space: target, enabled }))
    return result.ok
  }
  assert.equal(await toggle(colleague, path, true), true)
  assert.deepEqual(await enabledSpaces(colleague), [path])
  assert.deepEqual(await enabledSpaces(studio), [])
  assert.equal(await toggle(customer, INTERNAL, true), false)
  assert.equal(await toggle(colleague, path, false), true)
  assert.deepEqual(await enabledSpaces(colleague), [])
})

test('a delayed reminder stays private, follows opt-in and rechecks the task and space at delivery', async (t) => {
  const mail = await captureMail(t)
  const { studio, space, customer, path } = await createPilot(db)
  const { askForDecision, claimTask } = await import('../tasks/commands.ts')
  const { queueReminder, deliverReminder, setReminders } = await import('./reminders.ts')
  const { queue, SPACE_REMINDER_TOPIC } = await import('../queue.ts')
  const { changeStatus } = await import('./manage.ts')
  const { answerDecision } = await import('../tasks/decision-answer.ts')
  const { decisionHistory } = await import('../tasks/decisions.ts')
  const actor = await actorIn(customer, path)
  const recipient = await actorIn(studio, path)
  const jobs = []
  t.mock.method(queue, 'send', (topic, payload, options) => jobs.push({ topic, payload, options }))
  const wantsReminders = async (person, wanted) => {
    await setReminders(await sessionOf(person, path), wanted)
  }
  const [task, optedOut, withdrawn, resolved, paused, liveDecision] = await Array.fromAsync(
    { length: 6 },
    async () => await assignNew(actor, studio.handle, 'Draft of the Lighthouse project\nThree corrections')
  )
  const claim = async (id) => {
    const { message: ready } = await team.thread(id)
    return await claimTask(recipient, ready, 300)
  }
  const hold = async (id) => {
    const { task: root, epoch } = await claim(id)
    await askForDecision(recipient, root, {
      epoch,
      question: 'Publish the first page?',
      consequence: 'Everyone will see it.',
      side: 'client',
    })
  }
  await hold(resolved)
  await hold(liveDecision)
  await wantsReminders(studio, true)
  await queueReminder(space, task)
  assert.equal(jobs.length, 0)
  withLocalQueueBroker(t)
  await queueReminder(space, liveDecision)
  assert.equal(jobs.length, 0)
  await wantsReminders(customer, true)
  await Array.fromAsync([task, optedOut, withdrawn, resolved, paused, liveDecision], async (id) => {
    await queueReminder(space, id)
  })
  assert.equal(jobs.length, 6)
  assert.equal(jobs[0].topic, SPACE_REMINDER_TOPIC)
  assert.equal(jobs[0].options.delaySeconds, 86_400)
  assert.doesNotMatch(JSON.stringify(jobs.map((job) => job.payload)), /admin|giulia|Lighthouse|example.test|Aurora|space-/u)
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
  assert.match(message.text, new RegExp(`${path}/open/${task}\\b`, 'u'))
  assert.match(message.text, /It has been waiting at least one day for you to pick it up or reply\./u)
  assert.doesNotMatch(message.text + message.html, /Lighthouse|corrections|giulia|Aurora/u)
  await wantsReminders(studio, false)
  await deliver(1)
  await wantsReminders(studio, true)
  await claim(withdrawn)
  await deliver(2)
  const [request] = await decisionHistory(db, space.id, resolved)
  await answerDecision(actor, request.id, request.version, 'accept', '')
  await deliver(3)
  await deliver(5)
  const decision = await mail.receive('giulia@example.test')
  assert.ok(decision.text.includes(liveDecision))
  assert.doesNotMatch(decision.text + decision.html, /Lighthouse|Publish|first page|Aurora/u)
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
  const { deliverReminder, setReminders } = await import('./reminders.ts')
  const { queue } = await import('../queue.ts')
  const pilot = await createPilot(db, ...names)
  const jobs = []
  t.mock.method(queue, 'send', (_topic, payload) => jobs.push(payload))
  withLocalQueueBroker(t)
  const wantsReminders = async (person, slug = pilot.path) => {
    await setReminders(await sessionOf(person, slug), true)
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

test('a colleague who turns reminders on in Internal gets one for a task that waits for them', async (t) => {
  const { assignTask } = await import('../tasks/commands.ts')
  const { mail, wantsReminders, planned, deliverDue } = await remindedPilot(t, ['Onyx', 'lino', 'mara'])
  const [colleague, silent] = await Array.fromAsync(['nina', 'olmo'], async (handle) => ({
    userId: await createMember(db, handle),
    handle,
  }))
  await wantsReminders(colleague, INTERNAL)
  const assigned = await Array.fromAsync([colleague, silent], async ({ handle }) => {
    const { task } = await team.as(silent.handle).tasks.create('general', { text: 'Reread the price list', noSync: true })
    await onTask(silent, task.id, assignTask, handle)
    return task.id
  })
  await planned(1)
  await deliverDue()
  const { text } = await mail.receive('nina@example.test')
  assert.ok(text.includes(`/spaces/internal/open/${assigned[0]}`))
  assert.doesNotMatch(text, /price list/u)
  assert.equal(await mail.count(), 1)
})

test('the reminder of a question goes to who must answer, and stops when the task resumes', async (t) => {
  const { askQuestion, claimTask, unblockTask } = await import('../tasks/commands.ts')
  const { studio, customer, path, mail, wantsReminders, planned, deliverDue } = await remindedPilot(t, ['Quartz', 'noemi', 'saul'])
  await Array.fromAsync([studio, customer], async (person) => {
    await wantsReminders(person)
  })
  const ids = await Array.fromAsync(['waiting', 'answered', 'askedAgain'], async () => {
    const { task } = await team.as(customer.handle).tasks.create(path, { text: 'Fix the brochure', noSync: true })
    return task.id
  })
  const ask = async (id, question) => {
    await onTask(studio, id, claimTask, 300)
    await onTask(studio, id, askQuestion, { question })
  }
  await Array.fromAsync(ids, async (id) => {
    await ask(id, 'Which format?')
  })
  await planned(3)
  const [waiting, answered, askedAgain] = ids
  await onTask(customer, answered, unblockTask)
  await onTask(customer, askedAgain, unblockTask)
  await ask(askedAgain, 'How many copies?')
  await planned(4)

  await deliverDue()
  const reminders = await Array.fromAsync([waiting, askedAgain], async () => await mail.receive('saul@example.test'))
  const texts = reminders.map(({ text }) => text)
  assert.ok([waiting, askedAgain].every((id) => texts.some((text) => text.includes(id))))
  assert.doesNotMatch(reminders.map(({ text, html }) => text + html).join('\n'), /brochure|format\b|copies|Quartz/u)
  assert.equal(await mail.count(), 2)
})

test('the reminder of a question goes to the manager when the person it waited for leaves', async (t) => {
  const { removeMember } = await import('./manage.ts')
  const { askQuestion, claimTask } = await import('../tasks/commands.ts')
  const { studio, space, customer, path, mail, wantsReminders, planned, deliverDue } = await remindedPilot(t, ['Topaz', 'irma', 'ugo'])
  const colleague = await addColleague(db, space, 'pia')
  await Array.fromAsync([studio, customer], async (person) => {
    await wantsReminders(person)
  })
  const { task } = await team.as(customer.handle).tasks.create(path, { text: 'Fix the brochure', noSync: true })
  await onTask(colleague, task.id, claimTask, 300)
  await onTask(colleague, task.id, askQuestion, { question: 'Which format?' })
  await planned(1)
  assert.equal(await removeMember(studio.userId, path, customer.userId), true)
  await planned(2)
  await deliverDue()
  const { text } = await mail.receive('irma@example.test')
  assert.ok(text.includes(task.id))
  assert.equal(await mail.count(), 1)
})

test('the reminder of a question of Dev goes to the manager when its task is reassigned', async (t) => {
  const { askQuestion, assignTask, claimTask } = await import('../tasks/commands.ts')
  const { studio, space, customer, path, mail, wantsReminders, planned, deliverDue } = await remindedPilot(t, ['Pearl', 'lara', 'dino'])
  const colleague = await addColleague(db, space, 'sergio')
  await setLevel(db, space.id, 'dev', 'team')
  await Array.fromAsync([studio, colleague], async (person) => {
    await wantsReminders(person)
  })
  const { task } = await team.as(customer.handle).tasks.create(path, { text: 'Fix the brochure', noSync: true })
  await onTask(colleague, task.id, claimTask, 300)
  await onTask(colleague, task.id, askQuestion, { question: 'Which format?' })
  await onTask(colleague, task.id, assignTask, 'dev')
  await planned(1)
  await onTask(colleague, task.id, assignTask, colleague.handle)
  await planned(2)
  await deliverDue()
  const { text } = await mail.receive('lara@example.test')
  assert.ok(text.includes(task.id))
  assert.equal(await mail.count(), 1)
})

test('whoever left a private channel gets no reminder of its tasks', async (t) => {
  const { openChannel } = await import('../channels/manage.ts')
  const { askQuestion, assignTask, claimTask } = await import('../tasks/commands.ts')
  const { space, mail, wantsReminders, planned, deliverDue } = await remindedPilot(t, ['Ruby', 'carla', 'dora'])
  const [leaver, colleague] = [await addColleague(db, space, 'aldo'), await addColleague(db, space, 'bea')]
  await wantsReminders(leaver)
  const { channel } = await openChannel(space, 'confidential', { userId: colleague.userId, isPrivate: true })
  await joinChannel(db, channel.path, leaver.userId)
  const { task: assigned } = await team.as('bea').tasks.create(channel.path, { text: 'Reread', noSync: true })
  await onTask(colleague, assigned.id, assignTask, 'aldo')
  const { task: asked } = await team.as('aldo').tasks.create(channel.path, { text: 'Write', noSync: true })
  await onTask(colleague, asked.id, claimTask, 300)
  await onTask(colleague, asked.id, askQuestion, { question: 'By when?' })
  await planned(2)

  await leaveChannel(db, channel.path, leaver.userId)
  await deliverDue()
  assert.equal(await mail.count(), 0)
  await joinChannel(db, channel.path, leaver.userId)
  await deliverDue()
  assert.equal(await mail.count(), 2)
})
