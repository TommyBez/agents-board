import assert from 'node:assert/strict'
import { test } from 'node:test'

import { openChannel } from '../../lib/testing/web/space-fixtures.mjs'
import { article, button, chooseOption, clientSpace, DESKTOP, details, heading, newTask } from './client-space.mjs'
import { checkLayout, toast, visible } from './helpers.mjs'

const QUESTION = 'Can I use “Quick guide”?'

const ask = async (page) => {
  await button(details(page), 'Claim').click()
  const request = await chooseOption(page, 'Ask for a decision')
  await request.getByText('@anna decides · Aurora', { exact: true }).waitFor()
  await request.getByLabel('Question').fill(QUESTION)
  await request.getByLabel('What happens if they confirm?').fill('I will use the version agreed in the draft.')
  await button(request, 'Ask and pause the task').click()
  await request.waitFor({ state: 'hidden' })
}

const answerTask = async (client, studio) => {
  await button(details(client), 'Reply and unblock').click()
  const answer = client.getByRole('dialog', { name: 'Reply and unblock' })
  await answer.getByLabel('Reply in the conversation').fill('No, only in Italian.')
  await button(answer, 'Reply and unblock').click()
  await answer.waitFor({ state: 'hidden' })
  await studio.clock.fastForward(1000)
  await article(studio, 'No, only in Italian.').waitFor()
}

test(
  'a task with an expected result waits for a decision and an answer of the client, then is completed',
  { timeout: 240_000 },
  async (t) => {
    const { app, studio, aurora: path, client } = await clientSpace(t)
    await openChannel(client, 'copy')
    await Promise.all([client.clock.install(), studio.clock.install()])
    const task = await newTask(client, `${path}/c/copy`, {
      text: 'Rewrite the title of the guide',
      expected: 'A short title',
      assignee: /@giulia/u,
    })
    await studio.goto(task)
    await visible(studio.getByText('Expected result · A short title')).first().waitFor()
    await ask(studio)
    await client.clock.fastForward(1000)
    await heading(client, QUESTION).waitFor()
    await details(client).getByText('You decide', { exact: true }).waitFor()
    await details(client).getByText('@anna · Aurora', { exact: true }).waitFor()
    assert.equal(await button(client, 'Withdraw request').count(), 0)
    await checkLayout(client, 'space-decision')
    await client.setViewportSize(DESKTOP)
    await button(details(studio), 'Withdraw request').click()
    await details(studio).getByRole('checkbox', { name: 'The task returns to To do, without a decision.' }).check()
    await button(details(studio), 'Confirm').click()
    await client.clock.fastForward(1000)
    await heading(client, QUESTION).waitFor({ state: 'detached' })

    await button(details(studio), 'Claim').click()
    const question = await chooseOption(studio, 'Ask a question')
    await question.getByLabel('What do you need to know?').fill('Does the title also need to be in English?')
    await button(question, 'Ask a question').click()
    await client.clock.fastForward(1000)
    await visible(details(client).getByText('Does the title also need to be in English?', { exact: true }))
      .first()
      .waitFor()
    await answerTask(client, studio)

    await ask(studio)
    await client.clock.fastForward(1000)
    await details(client).getByText('Confirm the proposal', { exact: true }).click()
    await button(details(client), 'Reply and resume').click()
    await toast(client, 'Answer recorded. The task can resume.').waitFor()
    await studio.clock.fastForward(1000)
    await button(details(studio), 'Claim').click()
    await button(details(studio), 'Complete').click()
    const complete = studio.getByRole('dialog', { name: 'Complete task' })
    await complete.getByPlaceholder('Result or link…').fill('Revised title · Quick guide')
    await button(complete, 'Complete task').click()
    await client.clock.fastForward(1000)
    await details(client).getByText('Done', { exact: true }).waitFor()
    await details(client).getByText('Revised title · Quick guide', { exact: true }).waitFor()
    await checkLayout(client, 'space-result')
    await client.setViewportSize(DESKTOP)
    assert.deepEqual(app.errors, [])
  }
)
