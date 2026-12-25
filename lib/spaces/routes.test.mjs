import assert from 'node:assert/strict'
import { test } from 'node:test'

import { feedFields, parseSpaceQuery, peoplePath, sharedThreadPath, spacePath } from './routes.ts'

const space = 's-0123456789abcdef01234567'
const defaults = {
  preview: false,
  filters: { search: '', before: '', project: '', filter: 'all' },
  write: undefined,
  to: '',
  example: false,
  expired: false,
  after: undefined,
  internal: false,
  fromInside: false,
}

test('each space page has its own path', () => {
  assert.equal(spacePath(space), `/spazi/${space}`)
  assert.equal(peoplePath(space), `/spazi/${space}/persone`)
  assert.equal(peoplePath(space, true), `/spazi/${space}/persone?anteprima=1`)
  assert.equal(sharedThreadPath(space, 'space-1'), `/spazi/${space}/conversazione/space-1`)
  assert.equal(
    sharedThreadPath(space, 'space-1', { preview: true, filter: 'decision', after: 'c-2', internal: true, fromInside: true }),
    `/spazi/${space}/conversazione/space-1?anteprima=1&filtro=decision&dopo=c-2&interno=1&risposta=1`
  )
  assert.equal(
    spacePath(space, { search: 'note', project: 'Guida', filter: 'all', write: 'assign', to: 'anna', example: true }),
    `/spazi/${space}?q=note&progetto=Guida&scrivi=incarico&a=anna&esempio=1`
  )
  assert.equal(spacePath(space, { before: '', expired: true }), `/spazi/${space}?pagina=scaduta`)
  assert.deepEqual(feedFields({ preview: true, filter: 'mine', project: '' }), [
    ['anteprima', '1'],
    ['filtro', 'mine'],
  ])
})

test('the requests page reads its filters and the composer to open', () => {
  assert.deepEqual(parseSpaceQuery({ q: ' note ', prima: 'c-1', progetto: 'Guida', filtro: 'ready', scrivi: 'messaggio', a: 'anna' }), {
    ...defaults,
    filters: { search: 'note', before: 'c-1', project: 'Guida', filter: 'ready' },
    write: 'post',
    to: 'anna',
  })
  assert.deepEqual(parseSpaceQuery({ q: 'n', filtro: 'altro', scrivi: 'altro', pagina: 'scaduta', esempio: '1', dopo: 'c-2' }), {
    ...defaults,
    expired: true,
    example: true,
    after: 'c-2',
  })
  assert.equal(parseSpaceQuery({ scrivi: 'incarico' }).write, 'assign')
})

test('a shared thread reads its reply keys and the filters it returns to', () => {
  const query = { dopo: 'c-2', interno: '1', risposta: '1', filtro: 'decision', anteprima: '1', scrivi: 'messaggio' }
  assert.deepEqual(parseSpaceQuery(query), {
    ...defaults,
    preview: true,
    filters: { search: '', before: '', project: '', filter: 'decision' },
    write: 'post',
    after: 'c-2',
    internal: true,
    fromInside: true,
  })
  assert.deepEqual(parseSpaceQuery({}), defaults)
  assert.equal(parseSpaceQuery({ anteprima: '1' }).preview, true)
  assert.equal(parseSpaceQuery({ anteprima: ['1'] }).preview, false)
})
