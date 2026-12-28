import 'next/dist/server/node-environment-baseline.js'
import assert from 'node:assert/strict'

import { workAsyncStorage } from 'next/dist/server/app-render/work-async-storage.external.js'
import { workUnitAsyncStorage } from 'next/dist/server/app-render/work-unit-async-storage.external.js'
import { RequestCookies } from 'next/dist/server/web/spec-extension/cookies.js'

export const actingAs = async (t, userId, action, cookies = '') => {
  const { auth } = await import('../auth.ts')
  t.mock.method(auth.api, 'getSession', () => (userId === null ? null : { user: { id: userId } }))
  const background = []
  const afterContext = {
    after: (task) => {
      background.push(task)
    },
  }
  const headers = new Headers({ cookie: cookies })
  const work = { route: '/', page: '/page', incrementalCache: {}, afterContext }
  const request = { type: 'request', phase: 'action', headers, userspaceMutableCookies: new RequestCookies(headers) }
  try {
    return await workAsyncStorage.run(work, async () => await workUnitAsyncStorage.run(request, action))
  } finally {
    await Promise.all(background)
  }
}

export const redirected = async (action) => {
  await assert.rejects(action, ({ digest }) => digest?.startsWith('NEXT_REDIRECT;') === true)
}
