import assert from 'node:assert/strict'
import { test } from 'node:test'
import { signedOAuthQuery } from './oauth-query.ts'

test('a page continuation keeps repeated signed resources and prompt=login, dropping unrelated local parameters', () => {
  const query = signedOAuthQuery({
    resource: ['https://one.test', 'https://two.test'],
    notice: 'verify-failed',
    prompt: 'login',
    state: 'a+b & c',
    scope: 'unsigned',
    ba_param: ['resource', 'prompt', 'state', 'ba_param'],
    sig: 'a+/=',
  })
  const signed = new URLSearchParams(query)
  assert.deepEqual(signed.getAll('resource'), ['https://one.test', 'https://two.test'])
  assert.deepEqual(signed.getAll('ba_param').sort(), ['ba_param', 'prompt', 'resource', 'state'])
  assert.equal(signed.get('prompt'), 'login')
  assert.equal(signed.get('state'), 'a+b & c')
  assert.equal(signed.get('sig'), 'a+/=')
  assert.equal(signed.has('notice'), false)
  assert.equal(signed.has('scope'), false)
})

test('verification callbacks preserve every signed value and signature for the verifier to accept or reject', () => {
  const callback = '?scope=read&error=expired&sig=one&scope=write&ba_param=scope&sig=two'
  const signed = new URLSearchParams(signedOAuthQuery(callback))
  assert.deepEqual(signed.getAll('scope'), ['read', 'write'])
  assert.deepEqual(signed.getAll('sig'), ['one', 'two'])
  assert.equal(signed.get('ba_param'), 'scope')
  assert.equal(signed.has('error'), false)
})

test('neither a signature alone nor a parameter list alone starts an OAuth continuation', () => {
  for (const query of ['notice=suspended', 'client_id=client&sig=one', 'client_id=client&ba_param=client_id']) {
    assert.equal(signedOAuthQuery(query), null, query)
  }
})
