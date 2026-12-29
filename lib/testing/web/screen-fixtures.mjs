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

export const prepareAurora = async (app, db, studio) => {
  const name = 'Aurora'
  const path = await draft(studio, name)
  const reviewer = await connect(app, await studio.context().newPage(), 'revisione', {
    space: name,
    purpose: 'Controlla i testi prima della consegna',
  })
  const identity = await reviewer('whoami')
  assert.equal(identity.space.name, name)
  const invite = await send(app, studio, name, 'anna@example.test', 'Giulia Bianchi')
  const customer = await accept(app, db, invite, 'anna', 'Anna', path, { surname: 'Rossi' })
  const writer = await connect(app, await customer.context().newPage(), 'atlante', { purpose: 'Prepara i task di Anna' })
  const { task } = await writer('create_task', {
    channel: identity.space.channel,
    assignTo: identity.you.handle,
    text: 'Controlla le note della versione 2.4',
    expectedResult: 'Tre correzioni prima della pubblicazione',
    idempotencyKey: 'screen-anna',
  })
  assert.ok(task?.id)
  const { claim } = await reviewer('claim_task', { id: task.id })
  assert.ok(claim)
  return { reviewer, customer, id: task.id, epoch: claim.epoch, path }
}

export const seedAurora = async (app, db, studio) => {
  const request = await prepareAurora(app, db, studio)
  const { decision } = await request.reviewer('request_decision', {
    id: request.id,
    epoch: request.epoch,
    side: 'client',
    question: 'Includiamo anche le funzioni beta?',
    consequence: 'Il team le leggerà nella bozza condivisa.',
  })
  assert.equal(decision.decider, 'anna')
  return request
}
