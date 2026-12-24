import 'next/dist/server/node-environment-baseline.js'
import assert from 'node:assert/strict'

import { workAsyncStorage } from 'next/dist/server/app-render/work-async-storage.external.js'
import { workUnitAsyncStorage } from 'next/dist/server/app-render/work-unit-async-storage.external.js'

export const actingAs = async (t, userId, action) => {
  const { auth } = await import('../auth.ts')
  t.mock.method(auth.api, 'getSession', () => (userId === null ? null : { user: { id: userId } }))
  const background = []
  const afterContext = {
    after: (task) => {
      background.push(task)
    },
  }
  const request = { route: '/', page: '/page', forceStatic: true, incrementalCache: {}, afterContext }
  try {
    return await workAsyncStorage.run(request, async () => await workUnitAsyncStorage.run({ type: 'request', phase: 'action' }, action))
  } finally {
    await Promise.all(background)
  }
}

export const redirected = async (action) => {
  await assert.rejects(action, ({ digest }) => digest?.startsWith('NEXT_REDIRECT;') === true)
}
