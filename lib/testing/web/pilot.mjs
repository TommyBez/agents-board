import assert from 'node:assert/strict'

import { connect } from './agent.mjs'
import { accept, draft, send } from './space-fixtures.mjs'

export const openStudio = async (app) => {
  const { updateProfile } = await import('../../accounts/profiles.ts')
  const { pool } = await import('../../db/index.ts')
  app.cleanup.push(async () => {
    await pool.end()
  })
  await updateProfile('user-giulia', { firstName: 'Giulia', lastName: 'Bianchi', bio: null, links: [] })
  return await app.signIn('giulia')
}

export const prepareRequest = async (app, db, studio, { name, handle, first, surname, agent, objective, expected }) => {
  const path = await draft(studio, name, handle)
  const reviewer = await connect(app, await studio.context().newPage(), 'revisione', {
    space: name,
    purpose: 'Controlla i testi prima della consegna',
  })
  const identity = await reviewer('whoami')
  assert.equal(identity.space.name, name)
  const invite = await send(app, studio, name, `${handle}@example.test`, 'Giulia Bianchi')
  const customer = await accept(app, db, invite, handle, first, path, { surname })
  const writer = await connect(app, await customer.context().newPage(), agent, { purpose: `Prepara le richieste di ${first}` })
  const { task } = await writer('create_task', {
    channel: identity.space.channel,
    assignTo: identity.you.handle,
    text: objective,
    expectedResult: expected,
    idempotencyKey: `pilot-${handle}`,
  })
  assert.ok(task?.id)
  const { claim } = await reviewer('claim_task', { id: task.id })
  assert.ok(claim)
  return { writer, reviewer, customer, assignee: identity.you.handle, id: task.id, epoch: claim.epoch, path }
}

export const seedAurora = async (app, db, studio) => {
  const request = await prepareRequest(app, db, studio, {
    name: 'Aurora',
    handle: 'anna',
    first: 'Anna',
    surname: 'Rossi',
    agent: 'atlante',
    objective: 'Controlla le note della versione 2.4',
    expected: 'Tre correzioni prima della pubblicazione',
  })
  const { decision } = await request.reviewer('block_task', {
    id: request.id,
    epoch: request.epoch,
    reason: 'Includiamo anche le funzioni beta?',
    consequence: 'Il team le leggerà nella bozza condivisa.',
    resourceOwner: 'client',
  })
  assert.equal(decision.decider, 'anna')
  return request
}
