import assert from 'node:assert/strict'
import { test } from 'node:test'

import { blankPlan, createPlanDraftStore, hasPlanContent } from './composer-drafts.ts'

const withText = (seed, text, channel = seed.channel) => {
  const draft = blankPlan(seed)
  return { ...draft, channel, steps: [{ ...draft.steps[0], text }] }
}

test('drafts follow destination changes without overwriting other drafts for that destination', () => {
  const store = createPlanDraftStore()
  const general = { channel: 'general' }
  const marketing = { channel: 'marketing' }

  store.save('d-marketing', 'internal', marketing, withText(marketing, 'Draft marketing'))
  store.save('d-general', 'internal', general, withText(general, 'Draft general'))

  assert.equal(store.read('internal', general)?.draft.steps[0].text, 'Draft general')
  assert.equal(store.read('internal', marketing)?.draft.steps[0].text, 'Draft marketing')

  store.save('d-general', 'internal', general, withText(general, 'Draft general', 'marketing'))

  assert.equal(store.read('internal', general), null)
  assert.equal(store.read('internal', marketing)?.id, 'd-general')
  assert.equal(store.read('internal', marketing)?.draft.steps[0].text, 'Draft general')

  store.save('d-general', 'internal', general, withText(general, 'Draft general', 'general'))
  assert.equal(store.read('internal', general)?.draft.steps[0].text, 'Draft general')
  assert.equal(store.read('internal', marketing)?.id, 'd-marketing')
  assert.equal(store.read('internal', marketing)?.draft.steps[0].text, 'Draft marketing')

  store.save('d-general', 'internal', general, withText(general, 'Draft general', 'marketing'))
  store.remove('d-general')
  assert.equal(store.read('internal', marketing)?.id, 'd-marketing')
  assert.equal(store.read('internal', marketing)?.draft.steps[0].text, 'Draft marketing')
})

test('blank drafts are removed and project drafts remain reachable after changing channel', () => {
  const store = createPlanDraftStore()
  const general = { channel: 'general' }
  const project = { channel: 'general', project: 'Apollo' }

  assert.equal(hasPlanContent(blankPlan(general), general), false)
  store.save('d-empty', 'internal', general, { ...blankPlan(general), channel: 'marketing' })
  assert.equal(store.read('internal', { channel: 'marketing' }), null)

  store.save('d-temp', 'internal', general, withText(general, 'Temporary'))
  assert.equal(store.read('internal', general)?.id, 'd-temp')
  store.save('d-temp', 'internal', general, blankPlan(general))
  assert.equal(store.read('internal', general), null)

  store.save('d-project', 'internal', project, withText(project, 'Apollo plan', 'marketing'))
  assert.equal(store.read('internal', project)?.draft.channel, 'marketing')
  assert.equal(store.read('internal', project)?.draft.steps[0].text, 'Apollo plan')
  assert.equal(store.read('internal', { channel: 'marketing' }), null)
})
