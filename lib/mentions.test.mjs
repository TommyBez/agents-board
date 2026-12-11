// Run with: node --test lib/mentions.test.mjs (Node 23.6+ strips the types of mentions.ts by itself)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { foldText, mentionCandidates, mentionScore, personName, rankMentions } from './mentions.ts'

const people = [
  { handle: 'ines', name: 'Inès Moreau', kind: 'person' },
  { handle: 'tommaso', name: 'Tommaso Carnemolla', kind: 'person' },
  { handle: 'mara', name: 'Mara Tomei', kind: 'person' },
  { handle: 'zeta', name: 'Ottone Mas', kind: 'person' },
]
const agents = [{ handle: 'dev', name: 'Dev', kind: 'agent', role: 'Sviluppatore' }]

test('foldText drops case and diacritics', () => {
  assert.equal(foldText('Inès ÀÉ'), 'ines ae')
})

test('an empty query keeps everyone, in the given order', () => {
  assert.deepEqual(rankMentions(people, '').map((c) => c.handle), ['ines', 'tommaso', 'mara', 'zeta'])
})

test('handle prefix beats name-word prefix beats substring', () => {
  assert.deepEqual(rankMentions(people, 'tom').map((c) => c.handle), ['tommaso', 'mara'])
  assert.deepEqual(rankMentions(people, 'mas').map((c) => c.handle), ['zeta', 'tommaso'])
})

test('matching ignores accents both ways', () => {
  assert.equal(rankMentions(people, 'inès')[0].handle, 'ines')
  assert.equal(rankMentions(people, 'MOREAU')[0].handle, 'ines')
})

test('no match scores 0 and is hidden', () => {
  assert.equal(mentionScore(people[0], 'xyz'), 0)
  assert.deepEqual(rankMentions(people, 'xyz'), [])
})

test('the limit caps the list', () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ handle: `user-${i}`, name: `User ${i}`, kind: 'person' }))
  assert.equal(rankMentions(many, 'user').length, 8)
  assert.equal(rankMentions(many, 'user', 3).length, 3)
})

test('mentionCandidates puts agents first and leaves the viewer out', () => {
  const list = mentionCandidates({ people, agents }, 'tommaso')
  assert.equal(list[0].handle, 'dev')
  assert.ok(!list.some((c) => c.handle === 'tommaso'))
  assert.deepEqual(mentionCandidates(undefined, null), [])
})

test('personName falls back to the handle', () => {
  assert.equal(personName('ines', ' Inès ', 'Moreau'), 'Inès Moreau')
  assert.equal(personName('ines', null, ''), 'ines')
})
