import assert from 'node:assert/strict'
import { test } from 'node:test'

import { board } from '@vercel/board'

import { button } from '../../lib/testing/web/space-fixtures.mjs'
import { clientSpace, composer, DESKTOP, missing, post } from './client-space.mjs'
import { checkLayout, toast, visible } from './helpers.mjs'

test('suspending the space and removing a member revoke the corresponding access', { timeout: 240_000 }, async (t) => {
  const { app, studio, client, aurora, here } = await clientSpace(t)
  await post(client, 'Anna scrive in Aurora')
  await t.test('a paused space leaves its manager Accessi alone in the common frame, and its client nothing', async () => {
    const sidebar = studio.getByRole('navigation', { name: 'Navigazione' })
    await studio.goto(`${aurora}/accessi`)
    await button(studio, 'Sospendi spazio').click()
    await studio.getByText(/^Sospendi per entrambe le parti/u).waitFor()
    await button(studio, 'Conferma').click()
    await toast(studio, 'Spazio sospeso.').waitFor()
    await button(studio, 'Riattiva spazio').waitFor()
    await studio.clock.install()
    const polls = []
    studio.on('request', (request) => {
      const { pathname } = new URL(request.url())
      if (pathname.endsWith('/activity')) {
        polls.push(pathname)
      }
    })
    await Array.fromAsync([here, aurora, `${aurora}/persone`, `${aurora}/posta`], async (address) => {
      await studio.goto(address)
      await studio.waitForURL((url) => url.pathname === `${aurora}/accessi`)
    })
    await visible(studio.getByRole('heading', { name: 'Stato dello spazio · Sospeso', exact: true })).waitFor()
    await visible(sidebar.getByRole('button', { name: /^Cambia spazio/u })).waitFor()
    await visible(sidebar.getByRole('button', { name: 'Menu account' })).waitFor()
    const links = await visible(sidebar.getByRole('link')).evaluateAll((elements) => elements.map(({ pathname }) => pathname))
    assert.deepEqual(links, ['/spazi', `${aurora}/accessi`])
    assert.equal(await visible(sidebar.getByRole('button', { name: /^Cerca|^Nuovo|^Agenti|^Persone/u })).count(), 0)
    assert.equal(await visible(sidebar.getByRole('region')).count(), 0)
    await studio.clock.runFor(5000)
    assert.deepEqual(polls, [], 'A closed space does not poll')
    await checkLayout(studio, 'space-closed')
    await studio.setViewportSize(DESKTOP)
    await client.goto(here)
    await missing(client).waitFor()

    await studio.getByText('La riattivazione ripristina gli accessi validi.', { exact: true }).waitFor()
    await button(studio, 'Riattiva spazio').click()
    await toast(studio, 'Spazio attivo.').waitFor()
    await button(studio, 'Sospendi spazio').waitFor()
    await visible(sidebar.getByRole('link', { name: /^generale/u })).waitFor()
    await client.goto(here)
    await visible(client.getByText('Anna scrive in Aurora', { exact: true }))
      .first()
      .waitFor()
  })

  await t.test('whoever is removed with a thread open, a scheduled message and a claimed task gets nothing more', async () => {
    process.env.BOARD_URL = app.boardUrl
    const team = board({})
    const { principal } = await team.me()
    const { task } = await team
      .as('giulia')
      .tasks.create(aurora.split('/').at(-1), { text: 'Rileggi la copertina', for: `${principal}+anna` })
    const sent = async () => {
      const schedules = await team.schedules({})
      return schedules.filter(({ text }) => text === 'Promemoria di Anna').length
    }
    await composer(client).fill('Promemoria di Anna')
    await visible(button(client, 'Programma invio')).click()
    await visible(button(client, 'Conferma invio programmato')).click()
    await toast(client, 'Messaggio programmato').waitFor()
    assert.equal(await sent(), 1)
    await client.goto(`${aurora}/apri/${task.id}`)
    const details = visible(client.getByRole('region', { name: 'Dettagli task' }))
    await button(details, 'Prendi in carico').click()
    await details.getByText('In corso', { exact: true }).waitFor()

    await studio.goto(`${aurora}/accessi`)
    const row = studio
      .getByRole('listitem')
      .filter({ has: studio.getByText('Gestisci accesso') })
      .filter({ hasText: 'Anna Rossi' })
    await row.getByText('Gestisci accesso').click()
    await button(row, 'Rimuovi dallo spazio').click()
    await row.getByRole('checkbox', { name: /^Rimuovi @anna/u }).check()
    await button(row, 'Conferma').click()
    await row.waitFor({ state: 'detached' })
    assert.equal(await sent(), 0)
    await studio.goto(`${aurora}/c/generale/task`)
    const card = studio.getByRole('link').filter({ hasText: 'Rileggi la copertina' })
    await visible(card.getByText('Da fare', { exact: true })).waitFor()
    await visible(card.getByText('Chiunque', { exact: true })).waitFor()

    await team.as('giulia').reply(task.id, 'Notizia dopo l’uscita')
    await missing(client).waitFor({ timeout: 90_000 })
    assert.equal(await client.getByText('Notizia dopo l’uscita').count(), 0)
  })
})
