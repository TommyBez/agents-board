import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

import { auth, createMCPClient } from '@ai-sdk/mcp'

const redirectUrl = 'http://127.0.0.1:4242/callback'
const scope = 'board:read board:write'

export const connect = async ({ origin, cleanup }, page, name, { login, write = true, space, purpose } = {}) => {
  const serverUrl = `${origin}/api/mcp`
  const saved = {}
  const save = (key) => (value) => {
    saved[key] = value
  }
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
    clientInformation: () => saved.client,
    saveClientInformation: save('client'),
    authorizationServerInformation: () => saved.issuer,
    saveAuthorizationServerInformation: save('issuer'),
    tokens: () => saved.tokens,
    saveTokens: save('tokens'),
    codeVerifier: () => saved.verifier,
    saveCodeVerifier: save('verifier'),
    state: randomUUID,
    storedState: () => saved.state,
    saveState: save('state'),
    redirectToAuthorization: save('authorization'),
  }
  assert.equal(await auth(provider, { serverUrl, scope }), 'REDIRECT')
  assert.equal(saved.authorization.origin, origin)
  await page.goto(saved.authorization.href)
  await login?.()
  if (space) {
    await page.locator('#space').selectOption({ label: space })
  }
  if (purpose) {
    await page.locator('#agent-purpose').fill(purpose)
  }
  const permission = page.getByRole('checkbox', { name: /Consenti anche la scrittura/u })
  assert.equal(await permission.isChecked(), false)
  await permission.setChecked(write)
  await page.route(`${redirectUrl}**`, async (route) => {
    await route.fulfill({ body: 'OK' })
  })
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
    const { structuredContent, content } = await client.callTool({ name: tool, arguments: { as: name, ...args } })
    return structuredContent ?? JSON.parse(content[0].text)
  }
}
