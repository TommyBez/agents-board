const errors = [{ messageId: 'write' }]

export const valid = [
  `db.query('SELECT id FROM member WHERE "userId" = $1', [userId])`,
  `db.query('ALTER TABLE session RENAME TO sessions')`,
  `test('delete from the inbox removes only the thread')`,
  `test('delete from the inbox')`,
  `test('an update to the task will set a new deadline')`,
  `test('Update the draft, set the title and insert into the plan')`,
  `test('Insert into the list the values that are missing')`,
  `test('Elimina un messaggio, aggiorna il canale e inserisci il testo')`,
  `button('Delete')`,
  'assert.match(query, /insert into member/iu)',
]

export const invalid = [
  `db.query('INSERT INTO member (id) VALUES ($1)', [id])`,
  `db.query('insert into member values ($1)', [id])`,
  `db.query('INSERT INTO "user" SELECT * FROM source')`,
  `db.query('INSERT INTO session DEFAULT VALUES')`,
  'db.query(`UPDATE "user" SET name = $1`, [name])',
  'db.query(`update invite\n  set "createdAt" = now()\n  where email = $1`, [email])',
  `db.query('UPDATE public.member AS m SET reminders = true')`,
  `db.query('UPDATE member SET (side, role) = ($1, $2)')`,
  `db.query(\`UPDATE \${table} SET \${column} = $1\`, [value])`,
  `db.query(\`UPDATE "\${table}" SET name = $1\`, [name])`,
  `db.query('delete from space_channel where path = $1', [path])`,
  `db.query('Delete From session')`,
  `db.query('TRUNCATE TABLE member')`,
  `db.query('DELETE FROM session s USING member m WHERE m.id = s.id')`,
  `db.query('BEGIN; DELETE FROM session; COMMIT')`,
  `db.query('WITH gone AS (DELETE FROM session RETURNING id) SELECT * FROM gone')`,
  `db.query('WITH source AS (SELECT 1) INSERT INTO member SELECT * FROM source')`,
  `db.query(sql\`DELETE FROM \${session} WHERE id = \${id}\`)`,
].map((code) => ({ code, errors }))
