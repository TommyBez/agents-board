import { globSync, statSync } from 'node:fs'

const longJourneys = new Set([
  'tests/web/agent-isolation.test.mjs',
  'tests/web/channels.test.mjs',
  'tests/web/client-preview.test.mjs',
  'tests/web/instant-loads.test.mjs',
  'tests/web/instant-navigation.test.mjs',
  'tests/web/invitations.test.mjs',
  'tests/web/isolation.test.mjs',
  'tests/web/realtime.test.mjs',
  'tests/web/space-access.test.mjs',
  'tests/web/space-task.test.mjs',
  'tests/web/spaces.test.mjs',
  'tests/web/tasks.test.mjs',
])

const needsRunner = (file) => longJourneys.has(file) || file.endsWith('.property.test.mjs')

export const testShard = (args, shard) => {
  const [index, count] = shard.split('/').map(Number)
  const patterns = args.filter((arg) => arg.endsWith('.test.mjs'))
  const files = globSync(patterns).toSorted()
  const dedicated = files.filter(needsRunner).slice(0, count - 1)
  const shared = files
    .filter((file) => !dedicated.includes(file))
    .map((file) => ({ file, bytes: statSync(file).size }))
    .toSorted((a, b) => b.bytes - a.bytes)
  const groups = Array.from({ length: count - dedicated.length }, () => [])
  for (const [i, { file }] of shared.entries()) {
    const column = i % groups.length
    const reverse = Math.floor(i / groups.length) % 2 === 1
    groups[reverse ? groups.length - column - 1 : column].push(file)
  }
  const selected = index <= dedicated.length ? [dedicated[index - 1]] : groups[index - dedicated.length - 1]
  if (!selected?.length) {
    throw new Error(`Empty test shard ${shard}`)
  }
  return [...args.filter((arg) => !patterns.includes(arg)), ...selected]
}
