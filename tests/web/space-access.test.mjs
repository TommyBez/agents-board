import assert from 'node:assert/strict'
import { test } from 'node:test'

import { accept, review, send } from '../../lib/testing/web/space-fixtures.mjs'
import { button, chooseOption, clientSpace, DESKTOP, details, heading, newTask } from './client-space.mjs'
import { checkLayout, db } from './helpers.mjs'

const manageParticipants = async (app, studio, path) => {
  await studio.goto(`${path}/accessi`)
  await studio.getByText('Invita persona', { exact: true }).click()
  const address = studio.getByLabel('Indirizzo email').first()
  await address.fill('anna@example.test')
  await review(studio, 'Team')
  await studio.getByRole('alert').filter({ hasText: 'Questa persona fa già parte dello spazio.' }).waitFor()
  assert.equal(await address.inputValue(), 'anna@example.test')
  const carla = await accept(app, db, await send(app, studio, 'Aurora', 'carla@example.test'), 'carla', 'Carla', path)
  await studio.reload()
  const participant = studio
    .locator('li')
    .filter({ has: studio.getByText('Gestisci accesso') })
    .filter({ hasText: 'Carla' })
  const manage = async (name, confirm, acknowledge = false) => {
    if (!(await participant.locator('details').evaluate((element) => element.open))) {
      await participant.getByText('Gestisci accesso').click()
    }
    await button(participant, name).click()
    if (confirm) {
      await (acknowledge ? participant.getByRole('checkbox', { name: confirm }).check() : participant.getByText(confirm).waitFor())
      await button(participant, 'Conferma').click()
    }
  }
  await manage('Nomina referente', /Le decisioni in sospeso/u)
  await participant.getByText(/Referente cliente/u).waitFor()
  await manage('Disabilita collegamenti', /Revoca tutti i suoi agenti/u)
  await button(participant, 'Consenti collegamenti').waitFor()
  await carla.goto('/settings/agents')
  await carla.getByText('Collegamenti disabilitati dal gestore.').waitFor()
  assert.equal(await carla.getByText('Collega il tuo primo agente').count(), 0)
  await manage('Consenti collegamenti')
  await button(participant, 'Disabilita collegamenti').waitFor()
  await carla.reload()
  await carla.getByText('Collega il tuo primo agente', { exact: true }).waitFor()
  await manage('Rimuovi dallo spazio', /^Rimuovi @/u, true)
  await participant.waitFor({ state: 'detached' })
  await carla.goto('/')
  await carla.waitForURL('**/spazi')
  await carla.getByRole('heading', { name: 'Non hai spazi attivi' }).waitFor()
  const { rows } = await db.$client.query(`SELECT "suspendedAt" FROM "user" WHERE email = 'carla@example.test'`)
  assert.deepEqual(rows, [{ suspendedAt: null }])
  await carla.context().close()
}

test('a manager controls participation and archives a space', { timeout: 240_000 }, async (t) => {
  const { app, studio, aurora: path, client } = await clientSpace(t)

  await t.test('the manager changes who takes part, and archives only without open tasks', async () => {
    const task = await newTask(studio, `${path}/c/generale`, {
      text: 'Approva la copertina',
      expected: 'Un sì o un no',
      assignee: /@anna/u,
    })
    await manageParticipants(app, studio, path)
    assert.equal(await studio.getByRole('button', { name: 'Archivia spazio' }).count(), 0)
    await studio.getByText('Per archiviare, concludi o annulla il task aperto.', { exact: true }).waitFor()
    await checkLayout(studio, 'space-access')
    await studio.setViewportSize(DESKTOP)
    await studio.goto(task)
    const cancel = await chooseOption(studio, 'Annulla task')
    await button(cancel, 'Annulla task').click()
    await details(studio).getByText('Annullato', { exact: true }).waitFor()
    await studio.goto(`${path}/accessi`)
    await button(studio, 'Archivia spazio').click()
    await studio.getByRole('checkbox', { name: /I messaggi programmati vengono annullati/u }).check()
    await button(studio, 'Conferma').click()
    await heading(studio, 'Stato dello spazio · Archiviato').waitFor()
  })

  await t.test('an archived space, one that does not exist and a missing conversation are not available', async () => {
    await Array.fromAsync([path, `/spazi/s-${'0'.repeat(24)}`, `${path}/apri/m-missing`], async (address) => {
      await client.goto(address)
      await heading(client, 'Pagina non disponibile').waitFor()
    })
  })
  assert.deepEqual(app.errors, [])
})
