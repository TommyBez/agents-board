import assert from 'node:assert/strict'

import { collectPages } from '../board/pages.ts'
import { bothPlaces, everywhereIn } from '../testing/places.mjs'
import { connectIn } from '../testing/spaces.mjs'
import { testWorkspace } from '../testing/workspace.mjs'

const { db } = await testWorkspace({ sharedBoard: true, channels: ['bozze'] })
const everywhere = everywhereIn(await bothPlaces(db, 'bozze'))

everywhere(
  'the briefing lists the questions and formal decisions that wait for the person, not the stopped tasks they created',
  async ({ space, name: channel, side, referente, atlas, reviewer }) => {
    const appointed = await connectIn(db, space, referente, 'referente')
    const claimed = async (text) => {
      const { task } = await atlas.call('create_task', { channel, text, assignTo: reviewer.handle })
      const { claim } = await reviewer.call('claim_task', { id: task.id })
      return { id: task.id, epoch: claim.epoch }
    }
    const waiting = async ({ call }) => {
      const { items } = await collectPages(
        async (afterDecisions) => {
          const page = await call('get_briefing', { channel, limit: 1, afterDecisions })
          assert.equal(page.error, undefined)
          return { items: page.decisions, cursor: page.afterDecisions }
        },
        { maxItems: 10 }
      )
      return items.map(({ id, stop, waitsFor }) => ({ id, stop, waitsFor }))
    }

    const failed = await claimed('Pubblica la nota')
    await reviewer.call('fail_task', { ...failed, reason: 'Manca la fonte' })
    const formal = await claimed('Scegli il titolo')
    const proposal = { side, question: 'Va bene “Lancio”?', consequence: 'Sarà il titolo.' }
    await reviewer.call('request_decision', { ...formal, ...proposal })
    const question = await claimed('Controlla la versione')
    const { notification } = await reviewer.call('block_task', { ...question, question: 'Quale versione?' })
    await atlas.call('update_inbox', { action: 'read', id: question.id })

    assert.deepEqual(await waiting(atlas), [{ id: question.id, stop: 'question', waitsFor: notification.waitsFor }])
    assert.deepEqual(await waiting(appointed), [{ id: formal.id, stop: 'decision', waitsFor: referente.handle }])
    assert.deepEqual(await waiting(reviewer), [])
  }
)
