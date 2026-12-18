import { test } from 'node:test'
import assert from 'node:assert/strict'
import { actorLabel, mentionCandidates, mentionItemScore, peopleIn, rankActors, unresolvedMentionsNotice } from './mentions.ts'

const person = (handle, name) => ({ handle, name, kind: 'person' })
const handles = (candidates) => candidates.map((candidate) => candidate.handle)
const dev = { handle: 'dev', name: 'Dev', kind: 'agent', role: 'Sviluppatore' }
const reviewer = { handle: 'claude--lea', name: 'Claude', kind: 'external-agent', via: 'lea' }

test('directory searches put an exact person before their fleet and keep the full result set available', () => {
  const agents = Array.from({ length: 60 }, (_, i) => ({ handle: `agent${i}--lea`, name: 'Claude', via: 'lea', kind: 'external-agent' }))
  const actors = [...agents, person('lea', 'Léa Villa')]
  assert.equal(rankActors(actors, ' @LEA ', 5)[0].handle, 'lea')
  assert.equal(rankActors(actors, 'Léa').length, 61)
  assert.equal(rankActors(actors, '@').length, 61)
  assert.equal(rankActors(actors, 'agent59', 5)[0].handle, 'agent59--lea')
})

test('opening the menu lists agents first, then people by name, omitting the viewer and duplicate handles', () => {
  const zoe = person('zoe', 'Zoe Rossi')
  const ada = person('rossi', 'Ada Rossi')
  const data = {
    agents: [dev, reviewer],
    people: [zoe, person('lea', 'Lea'), ada, zoe, person('dev', 'Duplicate')],
  }
  const candidates = mentionCandidates(data, 'lea')
  assert.deepEqual(candidates, [reviewer, dev, ada, zoe])
  assert.deepEqual(handles(rankActors(candidates, '', 8)), ['claude--lea', 'dev', 'rossi', 'zoe'])
})

test('exact handles and handle prefixes lead, followed by name prefixes, name words and substrings', () => {
  const candidates = [
    person('iris', 'Iris Amari'),
    person('omari', 'Omar'),
    person('lea', 'Lea Marini'),
    person('rossi', 'Marta Rossi'),
    person('marco', 'Marco'),
    person('mar', 'Daria'),
  ]
  assert.deepEqual(handles(rankActors(candidates, ' MAR ', 8)), ['mar', 'marco', 'rossi', 'lea', 'omari', 'iris'])
  assert.deepEqual(rankActors(candidates, 'xyz', 8), [])
})

test('matching ignores case and accents in either the name or the query', () => {
  const candidates = [person('elena', 'Inès Moreau'), person('ines', 'Irene')]
  assert.deepEqual(handles(rankActors(candidates, 'INES', 8)), ['ines', 'elena'])
  assert.deepEqual(handles(rankActors(candidates, 'inès', 8)), ['ines', 'elena'])
  assert.deepEqual(handles(rankActors(candidates, 'moréau', 8)), ['elena'])
})

test('the eight visible suggestions include a later exact match and preserve order among ties', () => {
  const candidates = Array.from({ length: 10 }, (_, index) => person(`ada-${index}`, 'Ada'))
  candidates.push(person('ada', 'Ada'))
  assert.deepEqual(handles(rankActors(candidates, 'ada', 8)), ['ada', 'ada-0', 'ada-1', 'ada-2', 'ada-3', 'ada-4', 'ada-5', 'ada-6'])
})

test('the menu filter drops obsolete matches on each keystroke and matches display names as well as handles', () => {
  const items = [
    { label: 'maria' },
    { label: 'bea', keywords: ['Bea Mára'] },
    { label: 'tom', keywords: ['Tom Russo'] },
  ]
  const visible = (query) => items.filter((item) => mentionItemScore(item, query) > 0).map((item) => item.label)
  assert.deepEqual(visible(''), ['maria', 'bea', 'tom'])
  assert.deepEqual(visible('m'), ['maria', 'bea', 'tom'])
  assert.deepEqual(visible('ma'), ['maria', 'bea'])
  assert.deepEqual(visible('mar'), ['maria', 'bea'])
  assert.deepEqual(visible('mara'), ['bea'])
  assert.deepEqual(visible('maraz'), [])
})

test('assignee labels distinguish external agents from people and built-in agents', () => {
  assert.equal(actorLabel(reviewer), 'Claude via @lea')
  assert.equal(actorLabel(dev), '@dev')
  assert.equal(actorLabel(person('lea', 'Lea Rossi')), '@lea')
})

test('send notices list each unresolved handle once and stay silent when every mention resolved', () => {
  assert.equal(unresolvedMentionsNotice(undefined), null)
  assert.equal(unresolvedMentionsNotice([]), null)
  assert.match(unresolvedMentionsNotice(['@anna-', 'anna-']), /@anna- non corrisponde a nessuno/)
  const notice = unresolvedMentionsNotice(['@bea', 'lea', 'bea', '@lea'])
  assert.deepEqual(notice.match(/@+[^, ]+/g), ['@bea', '@lea'])
  assert.match(notice, /non corrispondono/)
})

test('a channel lists its own people when private and everyone otherwise, whatever its name', () => {
  const everyone = { people: [person('lea', 'Lea')], agents: [dev] }
  const restricted = { people: [person('zoe', 'Zoe')], agents: [] }
  const directory = { channels: [], everyone, private: { segreto: restricted } }
  assert.equal(peopleIn(directory, 'segreto'), restricted)
  assert.equal(peopleIn(directory, 'generale'), everyone)
  assert.equal(peopleIn(directory, 'constructor'), everyone)
})
