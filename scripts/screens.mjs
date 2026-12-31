import { board } from '@vercel/board'
import { eq } from 'drizzle-orm'

import { DEV_PROFILE } from '../lib/agents.ts'
import { organization, profile } from '../lib/db/schema.ts'
import { setLevel } from '../lib/spaces/internal-agents.ts'
import { expireInvitation } from '../lib/testing/time.mjs'
import { connect } from '../lib/testing/web/agent.mjs'
import { openStudio, prepareAurora, seedAurora } from '../lib/testing/web/screen-fixtures.mjs'
import { accept, button, draft, inviteToInternal, send } from '../lib/testing/web/space-fixtures.mjs'
import { archiveChannel, createMember, joinChannel, makePrivate, registerChannel } from '../lib/testing/workspace.mjs'

const boardOf = (app) => {
  process.env.BOARD_URL = app.boardUrl
  return board({})
}

const channelHome = async ({ app }) => {
  const page = await app.signIn('giulia')
  const team = boardOf(app)
  const elisa = team.as('elisa')
  const giulia = team.as('giulia')
  await elisa.post('general', 'The client demo is ready: we try it tomorrow at 10.')
  const plan = await giulia.post('general', 'Planning the Friday release. Who checks the notes?')
  await elisa.reply(plan.id, 'I will check them by Thursday.')
  await giulia.reply(plan.id, 'Perfect, thanks.')
  await elisa.post('general', 'I updated the price list with the new prices.')
  return { page, route: '/spaces/internal/c/general' }
}

const channelTasks = async ({ app }) => {
  const page = await app.signIn('giulia')
  const agent = await connect(app, await page.context().newPage(), 'qa')
  const create = async (text, claim = true) => await agent('create_task', { channel: 'general', text, claim })
  await create('Prepare the demo', false)
  await create('Record the video')
  const blocked = await create('Publish the price list')
  await agent('block_task', { id: blocked.task.id, epoch: blocked.claim.epoch, question: 'We need the go-ahead on prices' })
  const failed = await create('Import the contacts')
  await agent('fail_task', { id: failed.task.id, epoch: failed.claim.epoch, reason: 'The contacts file is empty' })
  return { page, route: '/spaces/internal/c/general/task' }
}

const inbox = async ({ app }) => {
  const page = await app.signIn('giulia')
  const colleague = await app.signIn('elisa')
  const agent = await connect(app, colleague, 'qa')
  await agent('post_message', { channel: 'general', text: 'There is news about the release.', to: 'giulia' })
  await agent('create_task', { channel: 'general', text: 'Reread the release notes', assignTo: 'giulia' })
  return { page, route: '/spaces/internal/inbox' }
}

const internalDecision = async ({ app }) => {
  const page = await app.signIn('giulia')
  const agent = await connect(app, await app.signIn('elisa'), 'qa')
  const text = 'Publish the January price list'
  const { task, claim } = await agent('create_task', { channel: 'general', text, claim: true })
  const first = await agent('request_decision', {
    id: task.id,
    epoch: claim.epoch,
    side: 'team',
    question: 'Should we also publish the prices for resellers?',
    consequence: 'The price list page shows them to everyone from today.',
  })
  await agent('request_decision', {
    id: task.id,
    epoch: first.task.task.epoch,
    side: 'team',
    question: 'Should we publish the reseller prices only in the reserved area?',
    consequence: 'Only people with reseller access see them, from today.',
    replaces: first.decision.version,
  })
  return { page, route: `/spaces/internal/c/general/conversation/${task.id}` }
}

const spaceHome = async ({ app, db }) => {
  const studio = await openStudio(app)
  const path = await draft(studio, 'Aurora')
  const invite = await send(app, studio, 'Aurora', 'anna@example.test', 'Giulia Bianchi')
  return { page: await accept(app, db, invite, 'anna', 'Anna', path), route: `${path}/c/general` }
}

const spacePeople = async ({ app, db }) => {
  const { customer, path } = await seedAurora(app, db, await openStudio(app))
  return { page: customer, route: `${path}/people` }
}

const spacesOverview = async ({ app, db }) => {
  const { customer } = await seedAurora(app, db, await openStudio(app))
  return { page: customer, route: '/spaces' }
}

const spaceQuestion = async ({ app, db }) => {
  const { reviewer, customer, path, id, epoch } = await prepareAurora(app, db, await openStudio(app))
  await reviewer('block_task', { id, epoch, question: 'Which of the two versions should I check, Italian or English?' })
  return { page: customer, route: `${path}/c/general/conversation/${id}` }
}

const spaceDecision = async ({ app, db }) => {
  const { customer, path, id } = await seedAurora(app, db, await openStudio(app))
  return { page: customer, route: `${path}/c/general/conversation/${id}` }
}

const spaceAccess = async ({ app, db }) => {
  const studio = await openStudio(app)
  const { path } = await seedAurora(app, db, studio)
  const space = path.split('/').at(-1)
  const [aurora] = await db.select({ id: organization.id }).from(organization).where(eq(organization.slug, space))
  const [anna] = await db.select({ userId: profile.userId }).from(profile).where(eq(profile.handle, 'anna'))
  const open = async (channel, name) => {
    await registerChannel(db, { path: channel, name, spaceId: aurora.id })
  }
  const [team, closed, old] = [boardOf(app), `${space}/0a1b2c3d`, `${space}/4e5f6a7b`]
  await open(closed, 'aurora-team')
  await makePrivate(db, closed, 'user-giulia')
  await joinChannel(db, closed, 'user-giulia')
  await joinChannel(db, closed, anna.userId)
  await team.as('giulia').tasks.create(closed, { text: 'Prepare the quote\nMargin is not for sharing.' })
  await open(old, 'old-campaign')
  await team.as('giulia').tasks.create(old, { text: 'Collect the photos' })
  await archiveChannel(db, old)
  return { page: studio, route: `${path}/access` }
}

const internalAgents = async ({ app, db }) => {
  const studio = await openStudio(app)
  const { path } = await seedAurora(app, db, studio)
  const [aurora] = await db
    .select({ id: organization.id })
    .from(organization)
    .where(eq(organization.slug, path.split('/').at(-1)))
  await setLevel(db, aurora.id, DEV_PROFILE, 'team')
  return { page: studio, route: `${path}/access` }
}

const internalAccess = async ({ app }) => {
  const page = await app.signIn('giulia')
  const colleague = await app.signIn('elisa')
  const agent = await connect(app, colleague, 'qa')
  await agent('whoami')
  await agent('create_task', { channel: 'general', text: 'Reread the release notes' })
  await agent('create_channel', { name: 'interviews', private: true })
  await agent('create_task', { channel: 'interviews', text: 'Choose the questions\nThe answers stay here.', assignTo: 'elisa' })
  const { task, claim } = await agent('create_task', { channel: 'interviews', text: 'Set the times', claim: true })
  await agent('block_task', { id: task.id, epoch: claim.epoch, question: 'Can we do them all in the morning?' })
  await agent('create_task', { channel: 'old-price-list', text: 'Archive the 2025 prices' })
  await page.goto('/spaces/internal/c/old-price-list')
  await button(page, 'Archive #old-price-list').click()
  await button(page.getByRole('dialog'), 'Archive channel').click()
  await page.waitForURL('**/c/general')
  await inviteToInternal(app, page, 'luca@example.test')
  return { page, route: '/spaces/internal/access' }
}

const adminRequest = async ({ app }) => {
  const visitor = await app.openPage()
  await visitor.goto('/request-invite')
  await visitor.getByLabel('Email', { exact: true }).fill('anna@example.test')
  await visitor.getByLabel('Full name').fill('Anna Rossi')
  await visitor
    .getByLabel(/^Who do you work with, and on what\?/u)
    .fill('With Giulia, on the copy for the Aurora campaign. I have to approve the drafts.')
  await button(visitor, 'Request an invite').click()
  await visitor.getByText('Request received.').waitFor()
  await app.mailbox.receive('giulia@example.test')
  const studio = await openStudio(app)
  await draft(studio, 'Aurora')
  return { page: studio, route: '/admin' }
}

const reviewRequest = async (page) => {
  const request = page.getByRole('listitem').filter({ hasText: 'Anna Rossi' })
  await button(request, 'Approve').click()
  await request.getByRole('combobox', { name: 'Space' }).selectOption({ label: 'Aurora' })
  await request.getByRole('radio', { name: 'Client' }).check()
}

const auroraInvitation = async (app) => {
  const studio = await openStudio(app)
  await draft(studio, 'Aurora')
  return await send(app, studio, 'Aurora', 'anna@example.test', 'Giulia Bianchi')
}

const relative = (url) => url.slice(new URL(url).origin.length)

const invitation = async ({ app }) => ({ route: relative(await auroraInvitation(app)), page: await app.openPage() })

const invitationEnded = async ({ app, db }) => {
  const route = relative(await auroraInvitation(app))
  await expireInvitation(db, 'anna@example.test')
  return { route, page: await app.openPage() }
}

const invitationOtherAccount = async ({ app }) => ({ route: relative(await auroraInvitation(app)), page: await app.signIn('elisa') })

const invitationConfirm = async ({ app }) => {
  const route = relative(await auroraInvitation(app))
  const page = await app.openPage()
  await page.goto(route)
  await app.enterCode(page, 'anna')
  await button(page, 'Accept and continue').waitFor()
  return { route, page }
}

const invitationProfile = async (seeds) => {
  const { page } = await invitationConfirm(seeds)
  await button(page, 'Accept and continue').click()
  await page.waitForURL('**/onboarding?space=*')
  return { route: relative(page.url()), page }
}

const invitationsWaiting = async ({ app, db }) => {
  await createMember(db, 'anna', { internal: false })
  const studio = await openStudio(app)
  await draft(studio, 'Aurora')
  await send(app, studio, 'Aurora', 'anna@example.test', 'Giulia Bianchi')
  await inviteToInternal(app, studio, 'anna@example.test', 'Giulia Bianchi')
  const page = await app.openPage()
  await page.goto('/sign-in')
  await app.enterCode(page, 'anna')
  await page.waitForURL('**/spaces')
  return { route: '/spaces', page }
}

const settingsAgents = async ({ app }) => {
  const page = await app.signIn('giulia')
  await draft(page, 'Aurora')
  await draft(page, 'Trift')
  const agent = await connect(app, await page.context().newPage(), 'qa', {
    spaces: [
      { name: 'Internal', write: true },
      { name: 'Aurora', write: false },
    ],
  })
  await agent('whoami', { space: 'internal' })
  return { page, route: '/settings/agents' }
}

export const screens = {
  'channel-home': {
    shows: 'Internal #general with messages and a reply thread',
    members: ['giulia', 'elisa'],
    seed: channelHome,
    ready: ['text=I updated the price list', 'role=link[name=/2 replies/]'],
  },
  'channel-tasks': {
    shows: 'Internal #general tasks: ready, claimed, blocked and failed',
    members: ['giulia'],
    seed: channelTasks,
    ready: ['text=Prepare the demo', 'text=Record the video', 'text=We need the go-ahead on prices', 'text=The contacts file is empty'],
  },
  inbox: {
    shows: 'Internal inbox with an unread mention and an assigned task',
    members: ['giulia', 'elisa'],
    seed: inbox,
    ready: [
      'article:has-text("There is news"):has-text("Mention")',
      'article:has-text("Reread the release notes"):has-text("Assigned to you")',
    ],
  },
  'internal-decision': {
    shows: 'Internal task where Giulia, the manager, has a decision to make on the second version of an agent’s proposal',
    members: ['giulia', 'elisa'],
    seed: internalDecision,
    ready: [
      'text="You decide"',
      'text="Should we publish the reseller prices only in the reserved area?"',
      'role=button[name="Reply and resume"]',
      'text="Earlier versions · 1"',
    ],
  },
  'space-home': {
    shows: 'Aurora #general as Anna finds it the first time, with the welcome',
    members: ['giulia'],
    seed: spaceHome,
    ready: ['text="Hi Anna"', 'text="Who replies"', 'text="Team · Manager"'],
  },
  'space-people': {
    shows: 'Aurora people and agents as Anna reads them',
    members: ['giulia'],
    seed: spacePeople,
    ready: [
      'text="@giulia · Manager · Contact"',
      'text="@anna · Contact"',
      'role=link[name=/See their tasks.*@atlas/]',
      'text=Can receive tasks >> nth=0',
    ],
  },
  'spaces-overview': {
    shows: 'The page of all the spaces of Anna, with a decision that waits for her',
    members: ['giulia'],
    seed: spacesOverview,
    ready: [
      'text="Attention"',
      'text=Check the notes for version 2.4 >> nth=0',
      'text=Should we include the beta features too?',
      'text="Your spaces"',
    ],
  },
  'space-question': {
    shows: 'Aurora task where an agent of the team asks Anna a question',
    members: ['giulia'],
    seed: spaceQuestion,
    ready: ['text="Waiting for an answer from @anna"', 'text=Which of the two versions', 'role=button[name="Reply and unblock"]'],
  },
  'space-decision': {
    shows: 'Aurora task where Anna has a decision to make',
    members: ['giulia'],
    seed: spaceDecision,
    ready: ['text="You decide"', 'text="Should we include the beta features too?"', 'role=button[name="Reply and resume"]'],
  },
  'space-access': {
    shows: 'Aurora access page as its manager, with a private channel and an archived one',
    members: ['giulia'],
    seed: spaceAccess,
    ready: [
      'text="Participants"',
      'text="Open tasks"',
      'text="Invitations"',
      'text="#aurora-team"',
      'text="Prepare the quote"',
      'text="1 task still open"',
    ],
  },
  'internal-agents': {
    shows: 'Aurora access page as its administrator, with Dev open to the Team',
    members: ['giulia'],
    seed: internalAgents,
    act: async (page) => {
      await page.getByRole('combobox', { name: 'Who can assign work to Dev' }).scrollIntoViewIfNeeded()
    },
    ready: ['text="Internal agents"', 'text="@dev · Developer"', 'role=combobox[name="Who can assign work to Dev"]'],
  },
  'internal-access': {
    shows: 'Internal access page as its manager, with a colleague, an agent, an invitation, a private channel and an archived one',
    members: ['giulia', 'elisa'],
    seed: internalAccess,
    ready: [
      'text="Participants"',
      'text="qa"',
      'text="Day-to-day team work"',
      'text="Sent · Team"',
      'text="#interviews"',
      'text="Choose the questions"',
      'text=Waiting for an answer from @elisa',
      'text="#old-price-list"',
    ],
  },
  'admin-request': {
    shows: 'Administration, approving the request of Anna with the invitation form beside her answer',
    members: ['giulia'],
    seed: adminRequest,
    act: reviewRequest,
    ready: ['text=With Giulia, on the copy for the Aurora campaign', 'role=button[name="Send invitation to Aurora"] >> nth=0'],
  },
  'admin-summary': {
    shows: 'Administration, the summary of the invitation for Anna before it is sent',
    members: ['giulia'],
    seed: adminRequest,
    act: async (page) => {
      await reviewRequest(page)
    },
    ready: ['text="anna@example.test joins Aurora as Client"', 'role=button[name="Send invitation to Aurora"]'],
  },
  invitation: {
    shows: 'The invitation to Aurora, as Anna opens it from the email',
    members: ['giulia'],
    seed: invitation,
    ready: ['text="You have an invitation to Aurora"', 'role=button[name="Send code"]'],
  },
  'invitation-ended': {
    shows: 'An invitation that has expired',
    members: ['giulia'],
    seed: invitationEnded,
    ready: ['text="The invitation to Aurora is no longer valid. Ask Giulia to send another one."'],
  },
  'invitation-other-account': {
    shows: 'The invitation of Anna, opened by Elisa',
    members: ['giulia', 'elisa'],
    seed: invitationOtherAccount,
    ready: ['text="The invitation is for another email address"', 'role=button[name="Switch account"]'],
  },
  'invitation-confirm': {
    shows: 'The confirmation Anna gives before she enters Aurora for the first time',
    members: ['giulia'],
    seed: invitationConfirm,
    ready: ['text="Join Aurora as Client"', 'role=button[name="Accept and continue"]'],
  },
  'invitation-profile': {
    shows: 'The profile Anna completes on her first access',
    members: ['giulia'],
    seed: invitationProfile,
    ready: ['text="Profile visible in Aurora"', 'role=button[name="Open Aurora"]'],
  },
  'invitations-waiting': {
    shows: 'The spaces of Anna with two invitations to accept',
    members: ['giulia'],
    seed: invitationsWaiting,
    ready: ['text="Your invitations"', 'text="Accept and continue" >> nth=1'],
  },
  'settings-agents': {
    shows: 'Agent settings with one authorized MCP connection spanning multiple spaces with granular permissions',
    members: ['giulia'],
    seed: settingsAgents,
    ready: ['text="Authorized applications"', 'text="qa"', 'text="Internal"', 'text="Aurora"', 'text="Add"'],
  },
}
