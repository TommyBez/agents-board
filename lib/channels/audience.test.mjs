import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from '../spaces/identity.ts'
import { audienceLine } from './audience.ts'

const interno = { id: INTERNAL, name: 'Interno' }
const aurora = { id: 'aurora', name: 'Aurora' }
const reader = (firstName, lastName = 'Rossi') => ({ firstName, name: `${firstName} ${lastName}` })

test('a public channel is read by both sides of a client space, and by the whole team in Interno', () => {
  assert.equal(audienceLine(aurora, null), 'Lo leggono Team e Aurora')
  assert.equal(audienceLine(interno, null), 'Lo legge tutto il Team')
})

test('a private channel names its members in alphabetical order', () => {
  assert.equal(audienceLine(interno, [reader('Luca'), reader('Giulia')]), 'Privato · Giulia, Luca')
  assert.equal(audienceLine(aurora, [reader('Giulia')]), 'Privato · Giulia')
})

test('two members with the same first name appear with their full names', () => {
  const readers = [reader('Luca', 'Verdi'), reader('Elisa'), reader('Luca', 'Bruni')]
  assert.equal(audienceLine(interno, readers), 'Privato · Elisa, Luca Bruni, Luca Verdi')
})

test('after four members the line gives the number of the others', () => {
  const names = ['Anna', 'Bruno', 'Carla', 'Dario', 'Elisa', 'Fabio', 'Giulia'].map((name) => reader(name))
  assert.equal(audienceLine(interno, names.slice(0, 4)), 'Privato · Anna, Bruno, Carla, Dario')
  assert.equal(audienceLine(interno, names.slice(0, 5)), 'Privato · Anna, Bruno, Carla, Dario e un’altra persona')
  assert.equal(audienceLine(interno, names), 'Privato · Anna, Bruno, Carla, Dario e altri 3')
})
