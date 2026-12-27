import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import { check, compile, parseConfig } from 'tla'

const without = (source, rules) => {
  let changed = source
  for (const rule of rules) {
    assert.ok(changed.includes(`${rule}: true,`), `the model has no rule ${rule}`)
    changed = changed.replace(`${rule}: true,`, `${rule}: false,`)
  }
  return changed
}

const callOf = ({ label }) => label.replace(/ line \d.*$/u, '')

export const loadModel = async (url) => {
  const fileName = fileURLToPath(url)
  const original = await readFile(fileName, 'utf-8')
  const compiled = async (broken) => {
    const spec = await compile({ source: without(original, broken), fileName })
    return { spec, config: parseConfig(spec.config) }
  }
  const { spec, config } = await compiled([])
  const explore = async (invariants, { broken = [] } = {}) => {
    const variant = await compiled(broken)
    const printed = []
    const { status, violation, distinctStates, queuedStates } = await check({
      ...variant.spec,
      config: { ...variant.config, invariants },
      isFingerprintDistanceSkipped: true,
      onPrint: (line) => {
        printed.push(line)
      },
    })
    const calls = violation?.trace.slice(1).map(callOf) ?? []
    return { status, violated: violation?.name, calls, distinctStates, queuedStates, output: printed.join('\n') }
  }
  return {
    notes: spec.notes,
    invariants: config.invariants,
    explore,
    violation: async (invariant, broken) => {
      const { status, violated, calls, output } = await explore([invariant], { broken })
      assert.equal(status, 'invariant-violation', output)
      assert.equal(violated, invariant)
      return calls
    },
  }
}
