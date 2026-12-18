import assert from 'node:assert/strict'
import { test } from 'node:test'
import { feedFields, isPreview, parseRequestsQuery, parseThreadQuery, peoplePath, sharedThreadPath, spacePath } from './routes.ts'

const space = 's-0123456789abcdef01234567'

test('each space page has its own path', () => {
  assert.equal(spacePath(space), `/spazi/${space}`)
  assert.equal(peoplePath(space), `/spazi/${space}/persone`)
  assert.equal(peoplePath(space, true), `/spazi/${space}/persone?anteprima=1`)
  assert.equal(sharedThreadPath(space, 'space-1'), `/spazi/${space}/conversazione/space-1`)
  assert.equal(
    sharedThreadPath(space, 'space-1', { preview: true, filter: 'decision', after: 'c-2', internal: true, fromInside: true }),
    `/spazi/${space}/conversazione/space-1?anteprima=1&filtro=decision&dopo=c-2&interno=1&risposta=1`,
  )
  assert.equal(
    spacePath(space, { search: 'note', project: 'Guida', filter: 'all', write: 'assign', to: 'anna', example: true }),
    `/spazi/${space}?q=note&progetto=Guida&scrivi=incarico&a=anna&esempio=1`,
  )
  assert.equal(spacePath(space, { before: '', expired: true }), `/spazi/${space}?pagina=scaduta`)
  assert.deepEqual(feedFields({ preview: true, filter: 'mine', project: '' }), [
    ['anteprima', '1'],
    ['filtro', 'mine'],
  ])
})

test('the requests page reads only its own query keys', () => {
  assert.deepEqual(parseRequestsQuery({ q: ' note ', prima: 'c-1', progetto: 'Guida', filtro: 'ready', scrivi: 'messaggio', a: 'anna' }), {
    preview: false,
    filters: { search: 'note', before: 'c-1', project: 'Guida', filter: 'ready' },
    expired: false,
    write: 'post',
    to: 'anna',
    example: false,
  })
  const fallback = parseRequestsQuery({ q: 'n', filtro: 'altro', scrivi: 'altro', pagina: 'scaduta', esempio: '1', dopo: 'c-2' })
  assert.deepEqual(fallback, {
    preview: false,
    filters: { search: '', before: '', project: '', filter: 'all' },
    expired: true,
    write: undefined,
    to: '',
    example: true,
  })
  assert.equal(parseRequestsQuery({ scrivi: 'incarico' }).write, 'assign')
})

test('a shared thread reads its reply keys and the filters it returns to', () => {
  const query = { dopo: 'c-2', interno: '1', risposta: '1', filtro: 'decision', anteprima: '1', scrivi: 'messaggio' }
  assert.deepEqual(parseThreadQuery(query), {
    preview: true,
    filters: { search: '', before: '', project: '', filter: 'decision' },
    after: 'c-2',
    internal: true,
    fromInside: true,
  })
  assert.deepEqual(parseThreadQuery({}), {
    preview: false,
    filters: { search: '', before: '', project: '', filter: 'all' },
    after: undefined,
    internal: false,
    fromInside: false,
  })
  assert.equal(isPreview({ anteprima: '1' }), true)
  assert.equal(isPreview({ anteprima: ['1'] }), false)
})
