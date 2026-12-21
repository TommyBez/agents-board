import drizzleEnforceWhere from './drizzle-where.mjs'
import noComments from './no-comments.mjs'
import noTestSqlFixtures from './no-test-sql-fixtures.mjs'

export default {
  meta: { name: 't-board' },
  rules: {
    'drizzle-enforce-where': drizzleEnforceWhere,
    'no-comments': noComments,
    'no-test-sql-fixtures': noTestSqlFixtures,
  },
}
