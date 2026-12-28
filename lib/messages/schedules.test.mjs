import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createMember, registerChannel, sessionOf, testWorkspace } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace({ sharedBoard: true })
await registerChannel(db, { path: 'generale/0a1b2c3d', name: 'delivery' })

const later = (hours) => new Date(Date.now() + hours * 3_600_000).toISOString()

const enter = async (handle) => await sessionOf({ userId: await createMember(db, handle), handle })

test('own schedules are listed by next send, with mentions as handles and without the canceled ones', async () => {
  const { listSchedules } = await import('./schedules.ts')
  const { scheduleMessage } = await import('./send.ts')
  const session = await enter('nora')
  const colleague = await enter('carla')
  const schedule = async (person, text, hours) =>
    await scheduleMessage(person, { channel: 'delivery' }, { text, files: [] }, { at: later(hours) })
  const last = await schedule(session, 'Ultimo giro con @carla', 48)
  const first = await schedule(session, 'Primo promemoria', 2)
  const canceled = await schedule(session, 'Annullato', 24)
  await schedule(colleague, 'Di qualcun altro', 1)
  const cancellation = await team.as('nora').cancelSchedule(canceled.id)
  assert.equal(cancellation.canceled, true)
  assert.match(last.text, /@\[/u)
  const rows = await listSchedules(session)
  assert.deepEqual(
    rows.map(({ id, text, channel, thread, everyMs, files }) => ({ id, text, channel, thread, everyMs, files })),
    [
      { id: first.id, text: 'Primo promemoria', channel: 'delivery', thread: null, everyMs: null, files: [] },
      { id: last.id, text: 'Ultimo giro con @carla', channel: 'delivery', thread: null, everyMs: null, files: [] },
    ]
  )
  assert.ok(rows[0].next < rows[1].next)
})

test('only the author can replace an upcoming delivery, then send it once immediately', async () => {
  const { changeSchedule, scheduleMessage } = await import('./send.ts')
  const { listSchedules } = await import('./schedules.ts')
  const author = await enter('alda')
  const other = await enter('dario')
  const original = await scheduleMessage(author, { channel: 'delivery' }, { text: 'Prima', files: [], noSync: true }, { at: later(4) })
  const edit = { now: false, text: 'Dopo', at: later(5), every: '1d' }
  await assert.rejects(changeSchedule(other, original.id, original.next, edit))
  await assert.rejects(changeSchedule(author, original.id, original.next, { ...edit, at: later(-1) }))
  await changeSchedule(author, original.id, original.next, edit)
  await assert.rejects(changeSchedule(author, original.id, original.next, edit))
  const pending = await listSchedules(author)
  assert.equal(pending.length, 1)
  const [updated] = pending
  assert.equal(updated.text, 'Dopo')
  assert.equal(updated.everyMs, 86_400_000)
  await changeSchedule(author, updated.id, updated.next, { now: true })
  await assert.rejects(changeSchedule(author, updated.id, updated.next, { now: true }))
  assert.deepEqual(await listSchedules(author), [])
  const { threads } = await team.threads({ channel: 'generale/0a1b2c3d' })
  assert.equal(threads.filter(({ message }) => message.text === 'Dopo').length, 1)
})

test('rescheduling a reply preserves its thread, attachments, exact mentions and sync choice', async () => {
  const { changeSchedule, scheduleMessage } = await import('./send.ts')
  const { listSchedules, ownSchedules } = await import('./schedules.ts')
  const author = await enter('dina')
  await enter('teo')
  const root = await team.as('dina').post('generale/0a1b2c3d', 'Allegati')
  const file = new File(['dati'], 'dati.txt', { type: 'text/plain' })
  const original = await scheduleMessage(author, { thread: root.id }, { text: 'Per @teo', files: [file], noSync: true }, { at: later(3) })
  const [before] = await listSchedules(author)
  await changeSchedule(author, original.id, original.next, { now: false, text: before.text, at: later(7) })
  const [after] = await ownSchedules(author.access, author.member.handle)
  assert.equal(after.re, root.id)
  assert.equal(after.text, original.text)
  assert.equal(after.noSync, true)
  assert.deepEqual(after.attachments, original.attachments)
  assert.deepEqual(before.files, ['dati.txt'])
})

test('editing text keeps a custom recurrence set outside the web app', async () => {
  const { changeSchedule } = await import('./send.ts')
  const { ownSchedules } = await import('./schedules.ts')
  const person = await enter('remo')
  const original = await team.as('remo').schedule('generale/0a1b2c3d', { text: 'Rapporto', at: later(4), every: '2d', times: 3 })
  await changeSchedule(person, original.id, original.next, { now: false, text: 'Rapporto aggiornato', at: original.next, every: 'keep' })
  const [updated] = await ownSchedules(person.access, person.member.handle)
  assert.equal(updated.every, original.every)
  assert.equal(updated.times, 3)
})

test('two simultaneous edits leave only the winning replacement', async () => {
  const { changeSchedule, scheduleMessage } = await import('./send.ts')
  const { listSchedules } = await import('./schedules.ts')
  const person = await enter('lino')
  const original = await scheduleMessage(person, { channel: 'delivery' }, { text: 'Iniziale', files: [] }, { at: later(4) })
  const edits = await Promise.allSettled(
    ['Prima', 'Seconda'].map(async (text) => {
      await changeSchedule(person, original.id, original.next, { now: false, text, at: later(6) })
    })
  )
  assert.equal(edits.filter((result) => result.status === 'fulfilled').length, 1)
  const left = await listSchedules(person)
  assert.equal(left.length, 1)
  assert.notEqual(left[0].id, original.id)
})

test('a lost send-now response recovers the delivered post without scheduling a duplicate', async (t) => {
  const { changeSchedule, scheduleMessage } = await import('./send.ts')
  const { listSchedules } = await import('./schedules.ts')
  const person = await enter('rino')
  const text = 'Consegna senza risposta'
  const original = await scheduleMessage(person, { channel: 'delivery' }, { text, files: [] }, { at: later(4) })
  const as = team.as.bind(team)
  t.mock.method(team, 'as', (...args) => {
    const writer = as(...args)
    const post = writer.post.bind(writer)
    return {
      ...writer,
      post: async (...input) => {
        await post(...input)
        throw new Error('Lost response')
      },
    }
  })
  await changeSchedule(person, original.id, original.next, { now: true })
  assert.deepEqual(await listSchedules(person), [])
  const { threads } = await team.threads({ channel: 'generale/0a1b2c3d', text })
  assert.equal(threads.length, 1)
})

test('a failed immediate send restores the schedule only after Board confirms there is no post', async (t) => {
  const { changeSchedule, scheduleMessage } = await import('./send.ts')
  const { listSchedules } = await import('./schedules.ts')
  const person = await enter('franca')
  const original = await scheduleMessage(person, { channel: 'delivery' }, { text: 'Da riprovare', files: [] }, { at: later(4) })
  const as = team.as.bind(team)
  t.mock.method(team, 'as', (...args) => ({
    ...as(...args),
    post: () => {
      throw new Error('Send failed')
    },
  }))
  await assert.rejects(changeSchedule(person, original.id, original.next, { now: true }), /Send failed/u)
  const pending = await listSchedules(person)
  assert.equal(pending.length, 1)
  assert.equal(pending[0].next, original.next)
  assert.equal(pending[0].text, original.text)
})
