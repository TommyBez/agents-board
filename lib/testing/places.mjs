import { test } from 'node:test'

import { addClient, addColleague, connectIn, createPilot } from './spaces.mjs'
import { createMember, INTERNO } from './workspace.mjs'

const withAgents = async (db, place) => ({
  ...place,
  atlas: await connectIn(db, place.space, place.creator, 'atlante'),
  reviewer: await connectIn(db, place.space, place.requester, 'revisione'),
})

const inInterno = async (db, channel) => {
  const person = async (handle, options) => ({ userId: await createMember(db, handle, options), handle })
  const manager = await person('giulia', { manager: true })
  return await withAgents(db, {
    space: INTERNO,
    channel,
    name: channel,
    side: 'team',
    manager,
    referente: manager,
    creator: await person('elisa'),
    requester: await person('luca'),
    stranger: await person('marta'),
  })
}

const inAClientSpace = async (db) => {
  const { studio, space, customer, path } = await createPilot(db, 'Aurora', 'capo', 'anna')
  return await withAgents(db, {
    space,
    channel: path,
    name: 'generale',
    side: 'client',
    manager: studio,
    referente: customer,
    creator: await addClient(db, space, 'bruno'),
    requester: await addColleague(db, space, 'nico'),
    stranger: await addColleague(db, space, 'olga'),
  })
}

export const bothPlaces = async (db, channel) => ({
  Interno: await inInterno(db, channel),
  'a client space': await inAClientSpace(db),
})

export const everywhereIn = (places) => (name, check) => {
  for (const [where, place] of Object.entries(places)) {
    test(`${name}, in ${where}`, async (t) => {
      await check(place, t)
    })
  }
}
