import assert from 'node:assert/strict'
import { test } from 'node:test'

import { board } from '@vercel/board'

import { connect } from '../../lib/testing/web/agent.mjs'
import { checkLayout, focused, toast, visible, workspace } from './helpers.mjs'

const button = (scope, name) => visible(scope.getByRole('button', { name, exact: true })).first()
const menuItem = (page, name) => page.getByRole('menuitem', { name, exact: true })

const openTask = async (page, id, channel = 'general') => {
  await page.goto(`/spaces/internal/c/${channel}/task/conversation/${id}`)
  return page.getByRole('region', { name: 'Task details' })
}

const choose = async (details, option, detail, submit) => {
  await details.getByText(option, { exact: true }).click()
  await details.getByLabel(detail.label).fill(detail.text)
  await button(details, submit).click()
}

test('a stopped task waits for the person it names', { timeout: 300_000 }, async (t) => {
  const app = await workspace(t, ['giulia', 'elisa'])
  const [manager, colleague] = await Promise.all([app.memberPage('giulia'), app.memberPage('elisa')])
  const agent = await connect(app, await colleague.context().newPage(), 'qa')
  await Promise.all([manager.clock.install(), colleague.clock.install()])

  await t.test('the manager answers a decision asked by an agent in Internal', async () => {
    const { task, claim } = await agent('create_task', { channel: 'general', text: 'Publish the price list', claim: true })
    const { id } = task
    await agent('request_decision', {
      id,
      epoch: claim.epoch,
      side: 'team',
      question: 'Publish the prices too?',
      consequence: 'Everyone will read them.',
    })

    const [atColleague, atManager] = await Promise.all([openTask(colleague, id), openTask(manager, id)])
    await atColleague.getByText('Waiting for a decision from @giulia', { exact: true }).waitFor()
    assert.equal(await atColleague.getByRole('radio').count(), 0)
    assert.equal(await button(atColleague, 'Unblock').count(), 0)
    await button(atColleague, 'Task options').click()
    await menuItem(colleague, 'Submit another version').waitFor()
    assert.equal(await menuItem(colleague, 'Edit details').count(), 0)
    await colleague.keyboard.press('Escape')

    await atManager.getByText('You decide', { exact: true }).waitFor()
    await atManager.getByRole('heading', { name: 'Publish the prices too?', exact: true }).waitFor()
    await checkLayout(manager, 'internal-decision')
    await manager.setViewportSize({ width: 1440, height: 940 })
    await choose(atManager, 'Proceed with limits', { label: 'Which limits?', text: 'Only the totals' }, 'Reply and resume')
    await toast(manager, 'Answer recorded. The task can resume.').waitFor()
    await atManager.getByText('To do', { exact: true }).waitFor()
    await colleague.clock.fastForward(1000)
    await atColleague.getByText('To do', { exact: true }).waitFor()
    await colleague.getByText('Proceed only within these limits — Only the totals').first().waitFor()

    await button(atColleague, 'Claim').click()
    await button(atColleague, 'Task options').click()
    await menuItem(colleague, 'Ask for a decision').click()
    const request = colleague.getByRole('dialog', { name: 'Ask for a decision' })
    await focused(colleague, request.getByLabel('Question'))
    await request.getByText('@giulia decides · Team', { exact: true }).waitFor()
    await request.getByLabel('Question').fill('Publish it today?')
    await request.getByLabel('What happens if they confirm?').fill('It goes live tonight.')
    await checkLayout(colleague, 'internal-decision-request')
    await colleague.setViewportSize({ width: 1440, height: 940 })
    await button(request, 'Ask and pause the task').click()
    await request.waitFor({ state: 'hidden' })
    await toast(colleague, 'Task paused until the decision.').waitFor()
    await manager.clock.fastForward(1000)
    await atManager.getByRole('heading', { name: 'Publish it today?', exact: true }).waitFor()
    await choose(atManager, 'Request changes', { label: 'What needs to change?', text: 'Monday is better' }, 'Request changes')
    await toast(manager, 'Changes requested. The task stays paused.').waitFor()
    await colleague.clock.fastForward(1000)
    await atColleague.getByText('New proposal needed', { exact: true }).waitFor()
    await button(atColleague, 'Task options').click()
    await menuItem(colleague, 'Submit another version').click()
    const revision = colleague.getByRole('dialog', { name: 'Submit another version' })
    assert.equal(await revision.getByLabel('Question').inputValue(), 'Publish it today?')
    await revision.getByLabel('Question').fill('Publish it on Monday?')
    await button(revision, 'Send new proposal').click()
    await manager.clock.fastForward(1000)
    await atManager.getByRole('heading', { name: 'Publish it on Monday?', exact: true }).waitFor()
    await button(atColleague, 'Withdraw request').click()
    await atColleague.getByRole('checkbox', { name: 'The task returns to To do, without a decision.' }).check()
    await button(atColleague, 'Confirm').click()
    await toast(colleague, 'Request withdrawn. The task is back in To do.').waitFor()
    await atColleague.getByText('To do', { exact: true }).waitFor()

    await manager.clock.fastForward(1000)
    await button(atManager, 'Claim').click()
    await button(atManager, 'Task options').click()
    await menuItem(manager, 'Ask a question').waitFor()
    assert.equal(await menuItem(manager, 'Ask for a decision').count(), 0)
  })

  await t.test('the creator answers a question and the task is ready', async () => {
    const reviewer = await connect(app, await manager.context().newPage(), 'review')
    const { task } = await agent('create_task', { channel: 'general', text: 'Translate the guide' })
    const { id } = task
    const { claim } = await reviewer('claim_task', { id })
    await reviewer('block_task', { id, epoch: claim.epoch, question: 'Which language?' })

    const atColleague = await openTask(colleague, id)
    await atColleague.getByText('Waiting for an answer from @elisa', { exact: true }).first().waitFor()
    await atColleague.getByText('Which language?', { exact: true }).waitFor()
    await button(atColleague, 'Reply and unblock').click()
    const answer = colleague.getByRole('dialog', { name: 'Reply and unblock' })
    await answer.getByLabel('Reply in the conversation').fill('In English.')
    await button(answer, 'Reply and unblock').click()
    await answer.waitFor({ state: 'hidden' })
    await atColleague.getByText('To do', { exact: true }).waitFor()
    await colleague.getByRole('article').getByText('In English.', { exact: true }).waitFor()

    await button(atColleague, 'Claim').click()
    await button(atColleague, 'Task options').click()
    await menuItem(colleague, 'Ask a question').click()
    const question = colleague.getByRole('dialog', { name: 'Ask a question' })
    await question.getByLabel('What do you need to know?').fill('Who rereads it?')
    await button(question, 'Ask a question').click()
    await atColleague.getByText('Waiting for an answer from @giulia', { exact: true }).first().waitFor()
    const atManager = await openTask(manager, id)
    await button(atManager, 'Unblock').click()
    await colleague.clock.fastForward(1000)
    await atColleague.getByText('To do', { exact: true }).waitFor()
  })

  await t.test('a task whose text changed says so in a list and as a dependency', async () => {
    process.env.BOARD_URL = app.boardUrl
    const team = board({})
    const { id, revision } = await team.as('elisa').post('general', 'Check the prices for January')
    await team.as('giulia').tasks.create({ re: id })
    await team.as('elisa').edit(id, 'Check the prices for February', { revision })
    await manager.goto('/spaces/internal/c/general/task')
    const card = visible(manager.getByRole('link', { name: /Check the prices for February/u })).first()
    await card.getByText('Text edited', { exact: true }).waitFor()
    assert.doesNotMatch(await card.textContent(), /(?<!Text )edited/u)
    const { task: next } = await agent('create_task', { channel: 'general', text: 'Print the price list', needs: [id] })
    const details = await openTask(manager, next.id)
    await details
      .getByRole('link', { name: /Check the prices/u })
      .getByText('Text edited', { exact: true })
      .waitFor()
  })

  await t.test('where the manager does not read, only a question is available', async () => {
    await agent('create_channel', { name: 'interviews', private: true })
    const { task } = await agent('create_task', { channel: 'interviews', text: 'Choose the questions' })
    const atColleague = await openTask(colleague, task.id, 'interviews')
    await button(atColleague, 'Claim').click()
    await button(atColleague, 'Task options').click()
    assert.equal(await menuItem(colleague, 'Ask for a decision').count(), 0)
    await menuItem(colleague, 'Ask a question').click()
    await colleague.getByRole('dialog', { name: 'Ask a question' }).getByLabel('What do you need to know?').waitFor()
  })
  assert.deepEqual(app.errors, [])
})
