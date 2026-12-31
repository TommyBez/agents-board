import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isMentionableHandle, isValidPersonHandle, normalizeHandle, personHandleIssue, suggestedHandle } from './handles.ts'
import { parseProfile, PROFILE_LIMITS } from './profile.ts'

test('a suggested handle is mentionable, editable and never reserved', () => {
  assert.equal(suggestedHandle('Élia D’Amico'), 'elia-d-amico')
  assert.equal(suggestedHandle('  Anja -- and   Luìs '), 'anja-and-luis')
  assert.equal(suggestedHandle(`${'A'.repeat(23)} Longname`), 'a'.repeat(23))
  for (const name of ['', 'Dev', 'T-Board', 'あいう', '123', 'Q']) {
    assert.equal(suggestedHandle(name), '')
  }
})

test('a person can use a normalized handle, but cannot take a reserved or external identity', () => {
  assert.equal(normalizeHandle('  @Anna-42 '), 'anna-42')
  for (const handle of ['a1', 'anna-42', 'a'.repeat(24)]) {
    assert.ok(isValidPersonHandle(handle), handle)
  }
  for (const handle of ['a', 'a'.repeat(25), '2anna', 'anna-', 'anna.rossi', 'anna--agent', normalizeHandle('@@anna')]) {
    assert.equal(isValidPersonHandle(handle), false, handle)
  }
  for (const name of ['dev', 't-board', 'admin', 'me', 'client']) {
    assert.equal(personHandleIssue(name), 'reserved', name)
  }
})

test('Board can mention agents whose names people cannot register', () => {
  for (const name of ['dev', 'anna--agent', 'a'.repeat(32)]) {
    assert.ok(isMentionableHandle(name), name)
  }
  for (const name of ['anna-', 'a'.repeat(33), 'anna/agent']) {
    assert.equal(isMentionableHandle(name), false, name)
  }
})

const profile = (links = []) => {
  const form = new FormData()
  form.set('firstName', '  Ada ')
  form.set('lastName', ' Lovelace ')
  for (const [label, url] of links) {
    form.append('linkLabel', label)
    form.append('linkUrl', url)
  }
  return form
}

test('profile parsing trims fields, drops empty rows and preserves link order and pairing', () => {
  const form = profile([
    [' Work ', ' https://example.test/ '],
    [' ', ''],
    ['Notes', 'http://example.test/notes'],
  ])
  form.set('bio', '   ')
  assert.deepEqual(parseProfile(form), {
    ok: true,
    value: {
      firstName: 'Ada',
      lastName: 'Lovelace',
      bio: null,
      links: [
        { label: 'Work', url: 'https://example.test/' },
        { label: 'Notes', url: 'http://example.test/notes' },
      ],
    },
  })
})

test('missing names, unmatched link fields and non-web URLs cannot be saved', () => {
  for (const field of ['firstName', 'lastName', 'linkLabel', 'linkUrl']) {
    const form = profile([['Work', 'https://example.test']])
    form.set(field, '  ')
    assert.equal(parseProfile(form).ok, false, field)
  }
  for (const [field, value] of [
    ['linkLabel', 'Extra'],
    ['linkUrl', 'https://extra.test'],
  ]) {
    const form = profile([['Work', 'https://example.test']])
    form.append(field, value)
    assert.equal(parseProfile(form).ok, false, field)
  }
  for (const url of ['/local', 'https://', 'mailto:ada@example.test', 'file:///tmp/file', 'ftp://example.test']) {
    assert.equal(parseProfile(profile([['Contact', url]])).ok, false, url)
  }
})

test('the maximum profile fits, one extra character or link does not', () => {
  const link = ['x'.repeat(PROFILE_LIMITS.label), 'https://example.test/'.padEnd(PROFILE_LIMITS.url, 'x')]
  const form = profile(Array.from({ length: PROFILE_LIMITS.links }, () => link))
  const texts = {
    firstName: 'a'.repeat(PROFILE_LIMITS.name),
    lastName: 'b'.repeat(PROFILE_LIMITS.name),
    bio: 'c'.repeat(PROFILE_LIMITS.bio),
  }
  for (const [field, longest] of Object.entries(texts)) {
    form.set(field, longest)
  }
  assert.equal(parseProfile(form).ok, true)
  for (const [field, longest] of Object.entries({ ...texts, linkLabel: link[0], linkUrl: link[1] })) {
    const tooLong = profile([link])
    tooLong.set(field, `${longest}x`)
    assert.equal(parseProfile(tooLong).ok, false, field)
  }
  assert.equal(parseProfile(profile(Array.from({ length: PROFILE_LIMITS.links + 1 }, () => link))).ok, false)
})
