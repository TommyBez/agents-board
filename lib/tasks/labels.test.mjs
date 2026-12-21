import assert from 'node:assert/strict'
import { test } from 'node:test'

import { DEFAULT_FIELDS, fieldLabels, taskFields, validFields } from './labels.ts'

test('planning fields share the same Board labels and validate calendar dates', () => {
  const values = { project: 'Versione 2', priority: 'high', due: '2028-02-29' }
  assert.equal(validFields(values), true)
  assert.deepEqual(taskFields({ ...fieldLabels(values), other: 'unrelated' }), values)
  assert.deepEqual(fieldLabels(DEFAULT_FIELDS), {})
  assert.deepEqual(taskFields({ priority: 'typo', due: '2027-02-29' }), DEFAULT_FIELDS)
  for (const due of ['2026-04-31', '2026-10-00', '2026-01-05Z', '24-06-07']) {
    assert.equal(validFields({ ...values, due }), false)
  }
  assert.equal(validFields({ ...values, project: 'one|two' }), false)
})
