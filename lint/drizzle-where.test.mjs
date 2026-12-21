import { test } from 'node:test'

import { RuleTester } from 'oxlint/plugins-dev'

import drizzleEnforceWhere from './drizzle-where.mjs'

const errors = [{ messageId: 'missing' }]

test('a write to a Drizzle table without where is reported', () => {
  new RuleTester({ languageOptions: { parserOptions: { lang: 'ts' } } }).run('drizzle-enforce-where', drizzleEnforceWhere, {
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
    invalid: [
      { code: 'await db.delete(user)', errors },
      { code: 'await db.delete(user).returning()', errors },
      { code: 'await tx.update(user).set({ name })', errors },
      { code: 'await tx.update(user).set({ name }).returning()', errors },
      { code: 'await this.db.delete(user)', errors },
      { code: 'await db.with(expired).delete(user)', errors },
      { code: 'await connection.update(user).set({ name })', errors },
      { code: 'await db.transaction(async (work) => { await work.delete(user) })', errors },
      { code: "import { user } from '@/lib/db/schema'; const clear = (handle) => handle.delete(user)", errors },
      { code: "import * as schema from '../db/schema'; const clear = (handle) => handle.delete(schema.user)", errors },
      { code: 'await db.delete(user).returning((row) => query.where(row))', errors },
    ],
  })
})
