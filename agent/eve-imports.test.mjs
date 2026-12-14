import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const agentDir = dirname(fileURLToPath(import.meta.url))
const root = dirname(agentDir)

function sources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sources(path)
    return /\.tsx?$/.test(entry.name) ? [path] : []
  })
}

function resolveRelative(from, specifier) {
  const base = resolve(dirname(from), specifier)
  const candidates = [base, `${base}.ts`, `${base}.tsx`, base.replace(/\.js$/, '.ts'), join(base, 'index.ts')]
  return candidates.find((path) => existsSync(path) && statSync(path).isFile())
}

test('modules reachable from agent/ import neither server-only nor the @/ alias', () => {
  const problems = []
  const seen = new Set()
  const queue = sources(agentDir)
  while (queue.length) {
    const file = queue.pop()
    if (seen.has(file)) continue
    seen.add(file)
    const { importedFiles } = ts.preProcessFile(readFileSync(file, 'utf8'), true, true)
    for (const { fileName: specifier } of importedFiles) {
      const where = relative(root, file)
      if (specifier === 'server-only' || specifier.startsWith('@/')) problems.push(`${where} imports '${specifier}'`)
      if (!specifier.startsWith('.')) continue
      const target = resolveRelative(file, specifier)
      if (target) queue.push(target)
      else problems.push(`${where} imports '${specifier}', which does not resolve`)
    }
  }
  assert.ok(seen.size > sources(agentDir).length, 'agent/ should reach modules outside it')
  assert.deepEqual(problems, [])
})
