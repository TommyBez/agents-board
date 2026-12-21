import drizzleEnforceWhere from './drizzle-where.mjs'
import noComments from './no-comments.mjs'
import noRawSql from './no-raw-sql.mjs'
import noTestSqlFixtures from './no-test-sql-fixtures.mjs'

export default {
  meta: { name: 't-board' },
  rules: {
    'drizzle-enforce-where': drizzleEnforceWhere,
    'no-comments': noComments,
    'no-raw-sql': noRawSql,
    'no-test-sql-fixtures': noTestSqlFixtures,
  },
}
