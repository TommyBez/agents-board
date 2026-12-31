import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from '../spaces/identity.ts'
import { audienceLine } from './audience.ts'

const internal = { id: INTERNAL, name: 'Internal' }
const aurora = { id: 'aurora', name: 'Aurora' }
const reader = (firstName, lastName = 'Rossi') => ({ firstName, name: `${firstName} ${lastName}` })

test('a public channel is read by both sides of a client space, and by the whole team in Internal', () => {
  assert.equal(audienceLine(aurora, null), 'Read by Team and Aurora')
  assert.equal(audienceLine(internal, null), 'Read by the whole Team')
})

test('a private channel names its members in alphabetical order', () => {
  assert.equal(audienceLine(internal, [reader('Luca'), reader('Giulia')]), 'Private · Giulia, Luca')
  assert.equal(audienceLine(aurora, [reader('Giulia')]), 'Private · Giulia')
})

test('two members with the same first name appear with their full names', () => {
  const readers = [reader('Luca', 'Verdi'), reader('Elisa'), reader('Luca', 'Bruni')]
  assert.equal(audienceLine(internal, readers), 'Private · Elisa, Luca Bruni, Luca Verdi')
})

test('after four members the line gives the number of the others', () => {
  const names = ['Anna', 'Bruno', 'Carla', 'Dario', 'Elisa', 'Fabio', 'Giulia'].map((name) => reader(name))
  assert.equal(audienceLine(internal, names.slice(0, 4)), 'Private · Anna, Bruno, Carla, Dario')
  assert.equal(audienceLine(internal, names.slice(0, 5)), 'Private · Anna, Bruno, Carla, Dario and one other person')
  assert.equal(audienceLine(internal, names), 'Private · Anna, Bruno, Carla, Dario and 3 others')
})
