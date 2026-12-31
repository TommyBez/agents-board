import { test } from 'node:test'

import { addClient, addColleague, connectIn, createPilot } from './spaces.mjs'
import { createMember, INTERNAL_SPACE } from './workspace.mjs'

const withAgents = async (db, place) => ({
  ...place,
  atlas: await connectIn(db, place.space, place.creator, 'atlas'),
  reviewer: await connectIn(db, place.space, place.requester, 'review'),
})

const inInternal = async (db, channel) => {
  const person = async (handle, options) => ({ userId: await createMember(db, handle, options), handle })
  const manager = await person('giulia', { manager: true })
  return await withAgents(db, {
    space: INTERNAL_SPACE,
    channel,
    name: channel,
    side: 'team',
    manager,
    contact: manager,
    creator: await person('elisa'),
    requester: await person('luca'),
    stranger: await person('marta'),
  })
}

const inAClientSpace = async (db) => {
  const { studio, space, customer, path } = await createPilot(db, 'Aurora', 'boss', 'anna')
  return await withAgents(db, {
    space,
    channel: path,
    name: 'general',
    side: 'client',
    manager: studio,
    contact: customer,
    creator: await addClient(db, space, 'bruno'),
    requester: await addColleague(db, space, 'nico'),
    stranger: await addColleague(db, space, 'olga'),
  })
}

export const bothPlaces = async (db, channel) => ({
  Internal: await inInternal(db, channel),
  'a client space': await inAClientSpace(db),
})

export const everywhereIn = (places) => (name, check) => {
  for (const [where, place] of Object.entries(places)) {
    test(`${name}, in ${where}`, async (t) => {
      await check(place, t)
    })
  }
}
