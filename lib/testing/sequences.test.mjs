import { property, sample, uuid } from 'fast-check'

import { testSequences } from './sequences.mjs'

const seed = 127
const numRuns = 19
const required = sample(uuid(), { seed, numRuns })

testSequences(import.meta.url, 'uneven batches cover the entire seeded sequence', { seed, numRuns }, (record) => ({
  required,
  property: property(uuid(), (value) => {
    record([value])
  }),
}))
