import { team } from '../lib/board.ts'
import { pool } from '../lib/db/index.ts'
import { inspectSpaces, mapExistingChannels } from '../lib/spaces/inventory.ts'

const flags = process.argv.slice(2)
try {
  if (!process.env.DATABASE_URL) throw new Error('Choose a DATABASE_URL and its corresponding Board first.')
  if (flags.some((flag) => flag !== '--deep' && !flag.startsWith('--internal=')))
    throw new Error('Supported arguments: --deep --internal=path1,path2')
  const chosen = flags.filter((flag) => flag.startsWith('--internal=')).flatMap((option) => option.slice('--internal='.length).split(','))
  const report = await inspectSpaces(pool, team, flags.includes('--deep'))
  if (chosen.length) await mapExistingChannels(pool, report, chosen)
  const result = chosen.length ? await inspectSpaces(pool, team, flags.includes('--deep')) : report
  console.log(JSON.stringify(result, null, 2))
  if (result.channels.some((c) => c.status === 'conflict')) process.exitCode = 2
} finally {
  await pool.end()
}
