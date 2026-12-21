import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import ts from 'typescript'

const agentDir = import.meta.dirname
const root = path.dirname(agentDir)

const sources = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      return entry.name === 'node_modules' ? [] : sources(entryPath)
    }
    return /\.tsx?$/u.test(entry.name) ? [entryPath] : []
  })

const resolveRelative = (from, specifier) => {
  const base = path.resolve(path.dirname(from), specifier)
  const candidates = [base, `${base}.ts`, `${base}.tsx`, base.replace(/\.js$/u, '.ts'), path.join(base, 'index.ts')]
  return candidates.find((candidate) => existsSync(candidate) && statSync(candidate).isFile())
}

test('modules reachable from agent/ import neither server-only nor the @/ alias', () => {
  const problems = []
  const seen = new Set()
  const queue = sources(agentDir)
  while (queue.length) {
    const file = queue.pop()
    if (seen.has(file)) {
      continue
    }
    seen.add(file)
    const { importedFiles } = ts.preProcessFile(readFileSync(file, 'utf-8'), true, true)
    for (const { fileName: specifier } of importedFiles) {
      const where = path.relative(root, file)
      if (specifier === 'server-only' || specifier.startsWith('@/')) {
        problems.push(`${where} imports '${specifier}'`)
      }
      if (!specifier.startsWith('.')) {
        continue
      }
      const target = resolveRelative(file, specifier)
      if (target) {
        queue.push(target)
      } else {
        problems.push(`${where} imports '${specifier}', which does not resolve`)
      }
    }
  }
  assert.ok(seen.size > sources(agentDir).length, 'agent/ should reach modules outside it')
  assert.deepEqual(problems, [])
})
