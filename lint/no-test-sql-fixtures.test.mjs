import { test } from 'node:test'

import { RuleTester } from 'oxlint/plugins-dev'

import { invalid, valid } from './no-test-sql-fixtures.cases.mjs'
import noTestSqlFixtures from './no-test-sql-fixtures.mjs'

test('SQL that writes rows is reported in any string, while reads and prose are not', () => {
  new RuleTester().run('no-test-sql-fixtures', noTestSqlFixtures, { valid, invalid })
})
