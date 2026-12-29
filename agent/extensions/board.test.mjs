import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isolateProcess } from '../../lib/testing/environment.mjs'

test('Dev denies Board extension tools by default, including new ones', async () => {
  isolateProcess()
  const { default: extension } = await import('./board.ts')
  const config = extension[Symbol.for('eve.mounted-extension-config')]
  assert.equal(await config.authorizeTool({ tool: 'claim_task' }), false)
  assert.equal(await config.authorizeTool({ tool: 'future_tool' }), false)
})
