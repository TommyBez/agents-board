import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const HARMLESS_EXTENSION_TOOLS = new Set(['no_reply'])

test('Dev replaces or disables every broad tool of the Board extension', () => {
  const extensionTools = path.join(path.dirname(createRequire(import.meta.url).resolve('@eve/board')), 'extension', 'tools')
  const devTools = fileURLToPath(new URL('../tools/', import.meta.url))
  const missing = readdirSync(extensionTools)
    .filter((file) => file.endsWith('.mjs'))
    .map((file) => file.replace(/\.mjs$/u, ''))
    .filter((tool) => !HARMLESS_EXTENSION_TOOLS.has(tool) && !existsSync(path.join(devTools, `board__${tool}.ts`)))
  assert.deepEqual(missing, [])
})
