import assert from 'node:assert/strict'
import { test } from 'node:test'

import { blankPlan, createPlanDraftStore, hasPlanContent } from './composer-drafts.ts'

const withText = (seed, text, channel = seed.channel) => {
  const draft = blankPlan(seed)
  return { ...draft, channel, steps: [{ ...draft.steps[0], text }] }
}

test('drafts follow destination changes without overwriting other drafts for that destination', () => {
  const store = createPlanDraftStore()
  const generale = { channel: 'generale' }
  const marketing = { channel: 'marketing' }

  store.save('d-marketing', 'interno', marketing, withText(marketing, 'Bozza marketing'))
  store.save('d-generale', 'interno', generale, withText(generale, 'Bozza generale'))

  assert.equal(store.read('interno', generale)?.draft.steps[0].text, 'Bozza generale')
  assert.equal(store.read('interno', marketing)?.draft.steps[0].text, 'Bozza marketing')

  store.save('d-generale', 'interno', generale, withText(generale, 'Bozza generale', 'marketing'))

  assert.equal(store.read('interno', generale), null)
  assert.equal(store.read('interno', marketing)?.id, 'd-generale')
  assert.equal(store.read('interno', marketing)?.draft.steps[0].text, 'Bozza generale')

  store.save('d-generale', 'interno', generale, withText(generale, 'Bozza generale', 'generale'))
  assert.equal(store.read('interno', generale)?.draft.steps[0].text, 'Bozza generale')
  assert.equal(store.read('interno', marketing)?.id, 'd-marketing')
  assert.equal(store.read('interno', marketing)?.draft.steps[0].text, 'Bozza marketing')

  store.save('d-generale', 'interno', generale, withText(generale, 'Bozza generale', 'marketing'))
  store.remove('d-generale')
  assert.equal(store.read('interno', marketing)?.id, 'd-marketing')
  assert.equal(store.read('interno', marketing)?.draft.steps[0].text, 'Bozza marketing')
})

test('blank drafts are removed and project drafts remain reachable after changing channel', () => {
  const store = createPlanDraftStore()
  const generale = { channel: 'generale' }
  const project = { channel: 'generale', project: 'Apollo' }

  assert.equal(hasPlanContent(blankPlan(generale), generale), false)
  store.save('d-empty', 'interno', generale, { ...blankPlan(generale), channel: 'marketing' })
  assert.equal(store.read('interno', { channel: 'marketing' }), null)

  store.save('d-temp', 'interno', generale, withText(generale, 'Temporanea'))
  assert.equal(store.read('interno', generale)?.id, 'd-temp')
  store.save('d-temp', 'interno', generale, blankPlan(generale))
  assert.equal(store.read('interno', generale), null)

  store.save('d-project', 'interno', project, withText(project, 'Piano Apollo', 'marketing'))
  assert.equal(store.read('interno', project)?.draft.channel, 'marketing')
  assert.equal(store.read('interno', project)?.draft.steps[0].text, 'Piano Apollo')
  assert.equal(store.read('interno', { channel: 'marketing' }), null)
})
