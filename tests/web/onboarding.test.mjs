import assert from 'node:assert/strict'
import { test } from 'node:test'

import { button, follow, heading, link, textbox } from '../../lib/testing/web/page.mjs'
import { sidebar, workspace } from './helpers.mjs'

test('a requested invite becomes an onboarded member who edits the profile and signs out', { timeout: 240_000 }, async (t) => {
  const app = await workspace(t, ['giulia'])
  const email = 'luca@example.test'

  const member = await app.openPage()
  const field = (name) => textbox(member, name)
  await member.goto('/request-invite')
  await field('Email').fill(email)
  await field('Nome e cognome').fill('Luca De Luca')
  await button(member, 'Richiedi un invito').click()
  await member.getByText('Richiesta ricevuta.').first().waitFor()
  const inviteRequest = await app.mailbox.receive('giulia@example.test')
  assert.ok(inviteRequest.text.includes(email))

  const admin = await app.signIn('giulia')
  await admin.goto('/admin')
  await button(admin.getByRole('listitem').filter({ hasText: email }), 'Approva e invita').click()
  await member.goto(await app.receiveInvite(email, 'giulia Test'))
  await app.enterCode(member, 'luca')
  await member.waitForURL('/onboarding')
  assert.equal(await field('Nome').inputValue(), 'Luca')
  assert.equal(await field('Cognome').inputValue(), 'De Luca')
  assert.equal(await field('Identificativo').inputValue(), 'luca-de-luca')
  await field('Identificativo').fill('giulia')
  await member.getByText('Questo identificativo è già in uso.').waitFor()
  await field('Identificativo').fill('luca')
  await member.getByText('@luca è disponibile.').waitFor()
  await follow(button(member, 'Entra in T-Board'), '/c/generale')
  await heading(member, 'generale').waitFor()

  const bio = member.getByLabel('Bio')
  const fields = async () => await member.locator('form').evaluate((form) => Object.fromEntries(new FormData(form)))
  const profile = { firstName: 'Lucio', lastName: 'De Luca', bio: 'Revisioni e rilasci', linkLabel: 'GitHub', linkUrl: '' }
  await member.goto('/profile')
  await field('Nome').fill('Lucio')
  await bio.fill('Revisioni e rilasci')
  await button(member, 'Aggiungi un link').click()
  await field('Etichetta del link 1').fill('GitHub')
  await button(member, 'Salva profilo').click()
  await member.getByRole('alert').filter({ hasText: 'Ogni link ha bisogno' }).waitFor()
  assert.deepEqual(await fields(), profile)
  await field('Indirizzo del link 1').fill('https://github.com/luca')
  await button(member, 'Salva profilo').click()
  const saved = member.locator('[aria-live="polite"]').filter({ hasText: 'Profilo salvato.' })
  await saved.waitFor()
  assert.deepEqual(await fields(), { ...profile, linkUrl: 'https://github.com/luca' })
  await bio.fill('Rilasci')
  await saved.waitFor({ state: 'detached' })

  await member.goto('/c/generale')
  const composer = field('Scrivi in #generale…')
  await composer.fill('Bozza da non tenere')
  await follow(sidebar(member).getByRole('link', { name: /^In arrivo/u }), '/posta')
  await follow(link(sidebar(member), 'generale'), '/c/generale')
  assert.equal(await composer.inputValue(), 'Bozza da non tenere')

  await sidebar(member)
    .getByRole('button', { name: /^Menu account/u })
    .click()
  await follow(button(member, 'Esci'), '/sign-in')
  await app.enterCode(member, 'luca')
  await member.waitForURL('/c/generale')
  assert.equal(await composer.inputValue(), '')
})
