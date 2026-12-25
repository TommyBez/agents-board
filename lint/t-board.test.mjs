import { test } from 'node:test'

import { RuleTester } from 'oxlint/plugins-dev'

import { invalid, valid } from './no-test-sql-fixtures.cases.mjs'
import plugin from './t-board.mjs'

const run = (rule, cases) => {
  new RuleTester({ languageOptions: { parserOptions: { lang: 'ts' } } }).run(rule, plugin.rules[rule], cases)
}
const reported = (messageId, codes) => codes.map((code) => ({ code, errors: [{ messageId }] }))

test('a write to a Drizzle table without where is reported', () => {
  run('drizzle-enforce-where', {
    valid: [
      'await db.delete(user).where(eq(user.id, id))',
      'await db.delete(user).where(eq(user.id, id)).returning({ id: user.id })',
      'await tx.update(user).set({ name }).where(eq(user.id, id))',
      'await tx.update(user).set({ name }).from(member).where(eq(user.id, member.userId)).returning()',
      'new Map().delete(key)',
      'const seen = new Set(); seen.delete(user)',
      'searchParams.delete("next")',
      'formData.delete("file")',
      "createHash('sha256').update(token).digest('hex')",
      'find.update(null)',
      'await board.delete(id, { revision })',
      "import { user } from './model'; cache.delete(user)",
    ],
    invalid: reported('missing', [
      'await db.delete(user)',
      'await db.delete(user).returning()',
      'await tx.update(user).set({ name })',
      'await tx.update(user).set({ name }).returning()',
      'await this.db.delete(user)',
      'await db.with(expired).delete(user)',
      'await connection.update(user).set({ name })',
      'await db.transaction(async (work) => { await work.delete(user) })',
      "import { user } from '@/lib/db/schema'; const clear = (handle) => handle.delete(user)",
      "import * as schema from '../db/schema'; const clear = (handle) => handle.delete(schema.user)",
      'await db.delete(user).returning((row) => query.where(row))',
    ]),
  })
})

test('raw SQL text on a database handle and sql.raw are reported', () => {
  run('no-raw-sql', {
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
      ...reported('query', [
        'await pool.query("select 1")',
        `await pool.query<Row>(\`select \${columns} from member\`, [id])`,
        'await client.query("BEGIN")',
        'await db.query(text, values)',
        'await tx.query({ text })',
        'await this.db.query("select 1")',
        'await db.$client.query("select 1")',
        'await db["query"]("select 1")',
        'await (await database()).query("select 1")',
        'await db?.query("select 1")',
        'await db.execute("select 1")',
        `await tx.execute(\`delete from \${table}\`)`,
        'await db.execute(statement)',
        'await writer.execute("delete from " + table)',
        'await (await pool.connect()).query("select 1")',
      ]),
      ...reported('raw', [
        'sql.raw(text)',
        `sql\`select 1 \${sql.raw(joins)}\``,
        'const { length } = [sql].map(sql.raw)',
        "import { sql as query } from 'drizzle-orm'; query.raw(text)",
        "import * as drizzle from 'drizzle-orm'; drizzle.sql.raw(text)",
      ]),
    ],
  })
})

test('SQL that writes rows is reported in any string, while reads and prose are not', () => {
  run('no-test-sql-fixtures', { valid, invalid: reported('write', invalid) })
})
