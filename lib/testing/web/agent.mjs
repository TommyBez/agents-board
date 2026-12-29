import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'

import { auth, createMCPClient } from '@ai-sdk/mcp'

export const connect = async ({ origin, cleanup }, page, name, { login, write = true, space, spaces } = {}) => {
  const serverUrl = `${origin}/api/mcp`
  const redirectUrl = await callbackServer(cleanup)
  const scope = 'board:read board:write'
  const local = {}
  const provider = {
    redirectUrl,
    clientMetadata: {
      client_name: name,
      redirect_uris: [redirectUrl],
      application_type: 'native',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope,
    },
    clientInformation: () => local.client,
    saveClientInformation: (client) => {
      local.client = client
    },
    saveAuthorizationServerInformation: (issuer) => {
      local.issuer = issuer
    },
    authorizationServerInformation: () => local.issuer,
    tokens: () => local.tokens,
    saveTokens: (tokens) => {
      local.tokens = tokens
    },
    saveCodeVerifier: (verifier) => {
      local.verifier = verifier
    },
    codeVerifier: () => local.verifier,
    state: randomUUID,
    storedState: () => local.state,
    saveState: (state) => {
      local.state = state
    },
    redirectToAuthorization: (url) => {
      local.redirect = url
    },
  }
  assert.equal(await auth(provider, { serverUrl, scope }), 'REDIRECT')
  assert.equal(local.redirect.origin, origin)
  await page.goto(local.redirect.href)
  if (login) {
    await login(page)
  }
  const targetSpaces = spaces ?? (space ? [{ name: space, write }] : null)
  if (targetSpaces) {
    await Array.fromAsync(targetSpaces, async (entry) => {
      const group = page.getByRole('group', { name: `Permessi per ${entry.name}`, exact: true })
      await group.getByRole('radio', { name: entry.write ? 'Lettura e scrittura' : 'Solo lettura', exact: true }).check({ force: true })
    })
  } else {
    const group = page.getByRole('group').first()
    await group.waitFor()
    const readRadio = group.getByRole('radio', { name: 'Solo lettura', exact: true })
    assert.equal(await readRadio.isChecked(), true)
    if (write) {
      await group.getByRole('radio', { name: 'Lettura e scrittura', exact: true }).check({ force: true })
    }
  }
  await page.getByRole('button', { name: 'Autorizza', exact: true }).click()
  await page.waitForURL(`${redirectUrl}**`)
  const callback = new URL(page.url()).searchParams
  assert.ok(callback.has('code'))
  assert.equal(
    await auth(provider, {
      serverUrl,
      scope,
      authorizationCode: callback.get('code'),
      callbackState: callback.get('state'),
      callbackIssuer: callback.get('iss') ?? undefined,
    }),
    'AUTHORIZED'
  )
  const client = await createMCPClient({ transport: { type: 'http', url: serverUrl, authProvider: provider } })
  cleanup.push(async () => {
    await client.close()
  })
  return async (tool, args = {}) => {
    const result = await client.callTool({ name: tool, arguments: { as: name, ...args } })
    if (result.structuredContent) {
      return result.structuredContent
    }
    return JSON.parse(result.content[0].text)
  }
}

const callbackServer = async (cleanup) => {
  const server = createServer((request, response) => {
    response.end('OK')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  cleanup.push(async () => {
    server.closeAllConnections()
    server.close()
    return await once(server, 'close')
  })
  return `http://127.0.0.1:${server.address().port}/callback`
}
