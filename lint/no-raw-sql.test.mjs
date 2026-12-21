import { test } from 'node:test'

import { RuleTester } from 'oxlint/plugins-dev'

import noRawSql from './no-raw-sql.mjs'

const query = [{ messageId: 'query' }]
const raw = [{ messageId: 'raw' }]

test('raw SQL text on a database handle and sql.raw are reported', () => {
  new RuleTester({ languageOptions: { parserOptions: { lang: 'ts' } } }).run('no-raw-sql', noRawSql, {
    valid: [
      'await db.select().from(user).where(eq(user.id, id))',
      'await db.query.user.findMany()',
      `await tx.execute(sql\`select pg_advisory_xact_lock(\${key})\`)`,
      `sql\`lower(\${user.email}) = \${email}\``,
      'sql.identifier(column.name)',
      'sql.param(until, claim.until)',
      'const { query } = new URL(address)',
      'url.query',
      'await board.query({ channel })',
      'await team.search.query("text")',
      'new URLSearchParams(location.search).get("query")',
      'await navigator.permissions.query({ name })',
      'const text = String.raw`a\\b`',
      'page.query("button")',
      'command.execute("ls")',
    ],
    invalid: [
      { code: 'await pool.query("select 1")', errors: query },
      { code: `await pool.query<Row>(\`select \${columns} from member\`, [id])`, errors: query },
      { code: 'await client.query("BEGIN")', errors: query },
      { code: 'await db.query(text, values)', errors: query },
      { code: 'await tx.query({ text })', errors: query },
      { code: 'await this.db.query("select 1")', errors: query },
      { code: 'await db.$client.query("select 1")', errors: query },
      { code: 'await db["query"]("select 1")', errors: query },
      { code: 'await (await database()).query("select 1")', errors: query },
      { code: 'await db?.query("select 1")', errors: query },
      { code: 'await db.execute("select 1")', errors: query },
      { code: `await tx.execute(\`delete from \${table}\`)`, errors: query },
      { code: 'await db.execute(statement)', errors: query },
      { code: 'await writer.execute("delete from " + table)', errors: query },
      { code: 'await (await pool.connect()).query("select 1")', errors: query },
      { code: 'sql.raw(text)', errors: raw },
      { code: `sql\`select 1 \${sql.raw(joins)}\``, errors: raw },
      { code: 'const { length } = [sql].map(sql.raw)', errors: raw },
      { code: "import { sql as query } from 'drizzle-orm'; query.raw(text)", errors: raw },
      { code: "import * as drizzle from 'drizzle-orm'; drizzle.sql.raw(text)", errors: raw },
    ],
  })
})
