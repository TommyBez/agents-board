// Run with: node --test lib/mentions.test.mjs (Node 23.6+ strips the types of mentions.ts by itself)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  actorLabel,
  foldText,
  mentionCandidates,
  mentionItemScore,
  mentionScore,
  personName,
  rankMentions,
  unresolvedMentionsNotice,
} from './mentions.ts'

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

test('mentionItemScore scores a menu item (label = handle, first keyword = name) like mentionScore', () => {
  for (const candidate of [...people, ...agents]) {
    const item = { value: candidate.handle, label: candidate.handle, keywords: [candidate.name] }
    for (const query of ['', 'tom', 'mas', 'moreau', 'ines', 'xyz', 'dev']) {
      assert.equal(mentionItemScore(item, query), mentionScore(candidate, query), `${candidate.handle} / ${query}`)
    }
  }
  assert.equal(mentionItemScore({ label: 'ines' }, 'in'), 80)
})

test('each keystroke filters against the current query: nothing matching an earlier query survives', () => {
  // What the menu shows after each keystroke of "@mara": every item it keeps matches the text typed so far.
  const items = mentionCandidates({ people, agents }, null).map((c) => ({ value: c.handle, label: c.handle, keywords: [c.name] }))
  for (const query of ['m', 'ma', 'mar', 'mara']) {
    const kept = new Set(items.filter((item) => mentionItemScore(item, query) > 0).map((item) => item.value))
    const shown = new Set(rankMentions(mentionCandidates({ people, agents }, null), query, Infinity).map((c) => c.handle))
    assert.deepEqual(kept, shown, query)
  }
  const final = items.filter((item) => mentionItemScore(item, 'mara') > 0).map((item) => item.value)
  assert.deepEqual(final, ['mara'])
})

test('a denied directory request drops the cached candidates', () => {
  const data = { people, agents }
  assert.equal(mentionCandidates(data, null, 401).length, 0)
  assert.equal(mentionCandidates(data, null, 403).length, 0)
  assert.equal(mentionCandidates(data, null, 404).length, 0)
  // A transient failure keeps the last good list.
  assert.equal(mentionCandidates(data, null, 500).length, 5)
  assert.equal(mentionCandidates(data, null).length, 5)
})

test('actorLabel names external agents "name via @person"', () => {
  assert.equal(actorLabel({ handle: 'claude--tommaso', name: 'Claude', via: 'tommaso' }), 'Claude via @tommaso')
  assert.equal(actorLabel({ handle: 'mara' }), '@mara')
  assert.equal(actorLabel({ handle: 'dev', name: 'Dev' }), '@dev')
})

test('unresolvedMentionsNotice says which handles stayed text, once each', () => {
  assert.equal(unresolvedMentionsNotice(undefined), null)
  assert.equal(unresolvedMentionsNotice([]), null)
  assert.match(unresolvedMentionsNotice(['anna-']), /@anna- non corrisponde a nessuno/)
  const many = unresolvedMentionsNotice(['@x', 'y', 'x'])
  assert.match(many, /@x, @y non corrispondono/)
})

test('toExactMentions turns known bare handles into exact mentions, outside code only', async () => {
  const { toExactMentions } = await import('./mentions.ts')
  const known = new Map([['maria', 'p:x+maria'], ['claude--bea', 'p:x+claude--bea'], ['dev', 'p:x+dev']])
  const id = (handle) => known.get(handle) ?? null
  assert.equal(toExactMentions('ciao @maria e @Maria!', id), 'ciao @[p:x+maria] e @[p:x+maria]!')
  assert.equal(toExactMentions('@claude--bea guarda `@maria` e @ghost', id), '@[p:x+claude--bea] guarda `@maria` e @ghost')
  assert.equal(toExactMentions('```\n@dev\n``` mail a@maria.it @[p:x+dev] @proj/maria', id), '```\n@dev\n``` mail a@maria.it @[p:x+dev] @proj/maria')
  assert.equal(toExactMentions('@maria.', id), '@[p:x+maria].')
})
