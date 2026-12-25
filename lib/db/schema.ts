import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import type { AnyPgColumn, UpdateDeleteAction } from 'drizzle-orm/pg-core'

import { OPEN_DECISIONS } from '../spaces/decision-state'
import type { Choice, DecisionStatus } from '../spaces/decision-state'
import { INTERNAL, SHARED_PATH, SIDES } from '../spaces/identity'
import type { Side } from '../spaces/identity'

const internal = sql.raw(`'${INTERNAL}'`)
const sharedPath = sql.raw(`'${SHARED_PATH.source}'`)
const quoted = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(','))
const sides = quoted(SIDES)

const timestamptz = () => timestamp({ withTimezone: true })
const id = text().primaryKey()
const createdAt = timestamptz().notNull().defaultNow()
const authTimes = { createdAt: timestamp().notNull().defaultNow(), updatedAt: timestamp().notNull().defaultNow() }

const reference = (target: () => AnyPgColumn, onDelete: UpdateDeleteAction = 'no action') =>
  text().notNull().references(target, { onDelete })
const foreign = (name: string, column: AnyPgColumn, target: AnyPgColumn, onDelete: UpdateDeleteAction = 'no action') =>
  foreignKey({ name, columns: [column], foreignColumns: [target] }).onDelete(onDelete)

export const user = pgTable('user', {
  id,
  name: text().notNull(),
  email: text().notNull().unique('user_email_key'),
  emailVerified: boolean().notNull().default(false),
  image: text(),
  ...authTimes,
  suspendedAt: timestamptz(),
})

export const session = pgTable(
  'session',
  {
    id,
    expiresAt: timestamp().notNull(),
    token: text().notNull().unique('session_token_key'),
    ...authTimes,
    ipAddress: text(),
    userAgent: text(),
    activeOrganizationId: text(),
    userId: text().notNull(),
  },
  (table) => [foreign('session_userId_fkey', table.userId, user.id, 'cascade')]
)

export const account = pgTable(
  'account',
  {
    id,
    accountId: text().notNull(),
    providerId: text().notNull(),
    userId: text().notNull(),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: timestamp(),
    refreshTokenExpiresAt: timestamp(),
    scope: text(),
    password: text(),
    ...authTimes,
  },
  (table) => [foreign('account_userId_fkey', table.userId, user.id, 'cascade')]
)

export const verification = pgTable('verification', {
  id,
  identifier: text().notNull(),
  value: text().notNull(),
  expiresAt: timestamp().notNull(),
  ...authTimes,
})

export const jwks = pgTable('jwks', {
  id,
  publicKey: text().notNull(),
  privateKey: text().notNull(),
  createdAt: timestamptz().notNull(),
  expiresAt: timestamptz(),
  alg: text(),
  crv: text(),
})

export const oauthClient = pgTable(
  'oauthClient',
  {
    id,
    clientId: text().notNull().unique('oauthClient_clientId_key'),
    clientSecret: text(),
    clientDiscoveryId: text(),
    disabled: boolean(),
    skipConsent: boolean(),
    enableEndSession: boolean(),
    subjectType: text(),
    scopes: jsonb(),
    clientCredentialsScopes: jsonb(),
    userId: text(),
    createdAt: timestamptz(),
    updatedAt: timestamptz(),
    name: text(),
    uri: text(),
    icon: text(),
    contacts: jsonb(),
    tos: text(),
    policy: text(),
    softwareId: text(),
    softwareVersion: text(),
    softwareStatement: text(),
    redirectUris: jsonb().notNull(),
    postLogoutRedirectUris: jsonb(),
    backchannelLogoutUri: text(),
    backchannelLogoutSessionRequired: boolean(),
    tokenEndpointAuthMethod: text(),
    applicationType: text(),
    jwks: text(),
    jwksUri: text(),
    grantTypes: jsonb(),
    responseTypes: jsonb(),
    requirePKCE: boolean(),
    dpopBoundAccessTokens: boolean(),
    referenceId: text(),
    metadata: jsonb(),
  },
  (table) => [index('oauthClient_userId_idx').on(table.userId), foreign('oauthClient_userId_fkey', table.userId, user.id, 'cascade')]
)

export const oauthClientAssertion = pgTable('oauthClientAssertion', {
  id,
  expiresAt: timestamptz().notNull(),
})

export const oauthResource = pgTable('oauthResource', {
  id,
  identifier: text().notNull().unique('oauthResource_identifier_key'),
  name: text().notNull(),
  accessTokenTtl: integer(),
  refreshTokenTtl: integer(),
  signingAlgorithm: text(),
  signingKeyId: text(),
  allowedScopes: jsonb(),
  customClaims: jsonb(),
  dpopBoundAccessTokensRequired: boolean(),
  disabled: boolean(),
  createdAt: timestamptz(),
  updatedAt: timestamptz(),
  policyVersion: integer(),
  metadata: jsonb(),
})

export const oauthClientResource = pgTable(
  'oauthClientResource',
  {
    id,
    clientId: text().notNull(),
    resourceId: text().notNull(),
    metadata: jsonb(),
    createdAt: timestamptz(),
  },
  (table) => [
    index('oauthClientResource_clientId_idx').on(table.clientId),
    index('oauthClientResource_resourceId_idx').on(table.resourceId),
    uniqueIndex('oauthClientResource_clientId_resourceId_uidx').on(table.clientId, table.resourceId),
    foreign('oauthClientResource_clientId_fkey', table.clientId, oauthClient.clientId, 'cascade'),
    foreign('oauthClientResource_resourceId_fkey', table.resourceId, oauthResource.identifier, 'cascade'),
  ]
)

export const oauthConsent = pgTable(
  'oauthConsent',
  {
    id,
    clientId: text().notNull(),
    userId: text(),
    referenceId: text(),
    resources: jsonb(),
    requestedUserInfoClaims: jsonb(),
    scopes: jsonb().$type<string[]>().notNull(),
    createdAt: timestamptz().notNull(),
    updatedAt: timestamptz().notNull(),
  },
  (table) => [
    index('oauthConsent_clientId_idx').on(table.clientId),
    uniqueIndex('oauthConsent_userId_clientId_uidx').on(table.userId, table.clientId),
    foreign('oauthConsent_clientId_fkey', table.clientId, oauthClient.clientId, 'cascade'),
    foreign('oauthConsent_userId_fkey', table.userId, user.id, 'cascade'),
  ]
)

const oauthToken = {
  id,
  clientId: text().notNull(),
  sessionId: text(),
  referenceId: text(),
  authorizationCodeId: text(),
  resources: jsonb(),
  requestedUserInfoClaims: jsonb(),
  expiresAt: timestamptz().notNull(),
  createdAt: timestamptz().notNull(),
  revoked: timestamptz(),
  confirmation: jsonb(),
  scopes: jsonb().notNull(),
}

export const oauthRefreshToken = pgTable(
  'oauthRefreshToken',
  {
    ...oauthToken,
    token: text().notNull().unique('oauthRefreshToken_token_key'),
    userId: text().notNull(),
    rotatedAt: timestamptz(),
    rotationReplayResponse: text(),
    rotationReplayExpiresAt: timestamptz(),
    authTime: timestamptz(),
  },
  (table) => [
    index('oauthRefreshToken_authorizationCodeId_idx').on(table.authorizationCodeId),
    index('oauthRefreshToken_clientId_idx').on(table.clientId),
    index('oauthRefreshToken_sessionId_idx').on(table.sessionId),
    index('oauthRefreshToken_userId_idx').on(table.userId),
    foreign('oauthRefreshToken_clientId_fkey', table.clientId, oauthClient.clientId, 'cascade'),
    foreign('oauthRefreshToken_sessionId_fkey', table.sessionId, session.id, 'set null'),
    foreign('oauthRefreshToken_userId_fkey', table.userId, user.id, 'cascade'),
  ]
)

export const oauthAccessToken = pgTable(
  'oauthAccessToken',
  {
    ...oauthToken,
    token: text().notNull().unique('oauthAccessToken_token_key'),
    userId: text(),
    refreshId: text(),
  },
  (table) => [
    index('oauthAccessToken_authorizationCodeId_idx').on(table.authorizationCodeId),
    index('oauthAccessToken_clientId_idx').on(table.clientId),
    index('oauthAccessToken_refreshId_idx').on(table.refreshId),
    index('oauthAccessToken_sessionId_idx').on(table.sessionId),
    index('oauthAccessToken_userId_idx').on(table.userId),
    foreign('oauthAccessToken_clientId_fkey', table.clientId, oauthClient.clientId, 'cascade'),
    foreign('oauthAccessToken_sessionId_fkey', table.sessionId, session.id, 'set null'),
    foreign('oauthAccessToken_userId_fkey', table.userId, user.id, 'cascade'),
    foreign('oauthAccessToken_refreshId_fkey', table.refreshId, oauthRefreshToken.id, 'cascade'),
  ]
)

export interface ProfileLink {
  label: string
  url: string
}

export const profile = pgTable('profile', {
  userId: text().primaryKey(),
  handle: text().notNull().unique('profile_handle_key'),
  createdAt,
  firstName: text().notNull(),
  lastName: text().notNull(),
  bio: text(),
  links: jsonb().$type<ProfileLink[]>().notNull().default([]),
})

export const privateChannel = pgTable(
  'private_channel',
  {
    path: text().primaryKey(),
    ownerUserId: text().notNull(),
    createdAt,
  },
  (table) => [foreign('private_channel_ownerUserId_fkey', table.ownerUserId, user.id)]
)

export const archivedChannel = pgTable(
  'archived_channel',
  {
    path: text().primaryKey(),
    archivedBy: text(),
    archivedAt: timestamptz().notNull().defaultNow(),
  },
  (table) => [foreign('archived_channel_archivedBy_fkey', table.archivedBy, user.id, 'set null')]
)

export const channelMember = pgTable(
  'channel_member',
  {
    path: text().notNull(),
    userId: text().notNull(),
    addedAt: timestamptz().notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: 'channel_member_pkey', columns: [table.path, table.userId] }),
    index('channel_member_user_idx').on(table.userId),
    foreign('channel_member_path_fkey', table.path, privateChannel.path, 'cascade'),
    foreign('channel_member_userId_fkey', table.userId, user.id, 'cascade'),
  ]
)

export const inviteRequest = pgTable(
  'invite_request',
  {
    id,
    email: text().notNull(),
    name: text(),
    note: text(),
    status: text().$type<'pending' | 'approved' | 'rejected'>().notNull().default('pending'),
    createdAt,
  },
  (table) => [
    uniqueIndex('invite_request_pending_email')
      .on(sql`lower(${table.email})`)
      .where(sql`${table.status} = 'pending'`),
    check('invite_request_status_check', sql`${table.status} IN ('pending', 'approved', 'rejected')`),
  ]
)

export const invite = pgTable(
  'invite',
  {
    id,
    email: text().notNull(),
    tokenHash: text().notNull().unique('invite_tokenHash_key'),
    invitedBy: text(),
    requestId: text(),
    expiresAt: timestamptz().notNull(),
    usedAt: timestamptz(),
    usedByUserId: text(),
    revokedAt: timestamptz(),
    sentAt: timestamptz(),
    createdAt,
  },
  (table) => [
    index('invite_email_idx').on(sql`lower(${table.email})`),
    uniqueIndex('invite_active_email')
      .on(sql`lower(${table.email})`)
      .where(sql`${table.usedAt} IS NULL AND ${table.revokedAt} IS NULL`),
    foreign('invite_invitedBy_fkey', table.invitedBy, user.id, 'set null'),
    foreign('invite_requestId_fkey', table.requestId, inviteRequest.id, 'set null'),
    foreign('invite_usedByUserId_fkey', table.usedByUserId, user.id, 'set null'),
  ]
)

export const mcpAgentIdentity = pgTable(
  'mcp_agent_identity',
  {
    profile: text().primaryKey(),
    userId: text().notNull(),
    agentName: text().notNull(),
    organizationId: text().notNull(),
    avatar: text(),
    clientId: text().notNull(),
    createdAt,
    lastSeenAt: timestamptz().notNull().defaultNow(),
    deletedAt: timestamptz(),
  },
  (table) => [
    uniqueIndex('mcp_agent_identity_user_agent').on(table.userId, table.agentName, table.organizationId),
    index('mcp_agent_identity_client_idx').on(table.clientId),
    foreign('mcp_agent_identity_userId_fkey', table.userId, user.id, 'cascade'),
  ]
)

export const devAgentDispatch = pgTable(
  'dev_agent_dispatch',
  {
    id,
    key: text().notNull().unique('dev_agent_dispatch_key_key'),
    kind: text().$type<'message' | 'task'>().notNull(),
    adminUserId: text().notNull(),
    messageId: text().notNull(),
    threadId: text().notNull(),
    channel: text().notNull(),
    taskEpoch: integer(),
    status: text().$type<'pending' | 'delivering' | 'delivered' | 'refused' | 'failed' | 'expired'>().notNull().default('pending'),
    attempts: integer().notNull().default(0),
    lastAttemptAt: timestamptz(),
    note: text(),
    createdAt,
  },
  (table) => [
    index('dev_agent_dispatch_open_idx')
      .on(table.status, table.createdAt)
      .where(sql`${table.status} IN ('pending', 'delivering')`),
    index('dev_agent_dispatch_thread_idx').on(table.threadId),
    foreign('dev_agent_dispatch_adminUserId_fkey', table.adminUserId, user.id, 'cascade'),
    check('dev_agent_dispatch_kind_check', sql`${table.kind} IN ('message', 'task')`),
    check(
      'dev_agent_dispatch_status_check',
      sql`${table.status} IN ('pending', 'delivering', 'delivered', 'refused', 'failed', 'expired')`
    ),
  ]
)

export const devAgentThread = pgTable(
  'dev_agent_thread',
  {
    threadId: text().primaryKey(),
    channel: text().notNull(),
    adminUserId: text().notNull(),
  },
  (table) => [foreign('dev_agent_thread_adminUserId_fkey', table.adminUserId, user.id, 'cascade')]
)

export const devAgentClaim = pgTable('dev_agent_claim', {
  taskId: text().primaryKey(),
  epoch: integer().notNull(),
  token: text().notNull(),
  until: timestamptz().notNull(),
})

export const mcpEventSubscription = pgTable(
  'mcp_event_subscription',
  {
    id,
    sourceId: text().notNull(),
    consentId: text().notNull(),
    principal: text().notNull(),
    name: text().notNull(),
    arguments: jsonb().$type<Record<string, unknown>>().notNull(),
    operationId: text().notNull(),
    reservedUntil: timestamptz(),
    generation: text(),
    endpoint: text(),
    activatedAt: timestamptz(),
    expiresAt: timestamptz(),
    lastDeliveryAt: timestamptz(),
    failedSince: timestamptz(),
    lastError: text(),
    suspended: boolean().notNull().default(false),
  },
  (table) => [
    index('mcp_event_subscription_consent_idx').on(table.consentId),
    index('mcp_event_subscription_source_idx').on(table.sourceId, table.expiresAt),
    foreign('mcp_event_subscription_consent_fkey', table.consentId, oauthConsent.id, 'cascade'),
  ]
)

export const organization = pgTable(
  'organization',
  {
    id,
    name: text().notNull(),
    slug: text().notNull().unique(),
    logo: text(),
    metadata: text(),
    createdAt,
    status: text().$type<'draft' | 'active' | 'paused' | 'archived'>().notNull().default('draft'),
    purpose: text().notNull().default(''),
    example: text().notNull().default(''),
    clientLeadId: text().references(() => user.id, { onDelete: 'set null' }),
    firstContactEmail: text(),
  },
  (t) => [
    check('space_status', sql`${t.status} in ('draft','active','paused','archived')`),
    check('space_path', sql`(${t.id} = ${internal} and ${t.slug} = ${internal}) or (${t.id} <> ${internal} and ${t.slug} ~ ${sharedPath})`),
  ]
)

export const member = pgTable(
  'member',
  {
    id,
    userId: reference(() => user.id, 'cascade'),
    organizationId: reference(() => organization.id, 'cascade'),
    role: text().notNull().default('member'),
    side: text().$type<Side>().notNull().default('team'),
    canConnect: boolean().notNull().default(true),
    createdAt,
    reminders: boolean().notNull().default(false),
    welcomedAt: timestamptz(),
  },
  (t) => [
    unique('space_membership').on(t.organizationId, t.userId),
    index('member_user_idx').on(t.userId),
    check(
      'member_side',
      sql`${t.side} in (${sides}) and (${t.side} = 'team' or (${t.role} = 'member' and ${t.organizationId} <> ${internal}))`
    ),
  ]
)

export const invitation = pgTable(
  'invitation',
  {
    id,
    organizationId: reference(() => organization.id, 'cascade'),
    email: text().notNull(),
    role: text().notNull().default('member'),
    side: text().$type<Side>().notNull().default('client'),
    canConnect: boolean().notNull().default(true),
    inviterId: reference(() => user.id, 'cascade'),
    status: text().notNull().default('pending'),
    expiresAt: timestamptz().notNull(),
    createdAt,
    sentAt: timestamptz(),
    acceptedBy: text().references(() => user.id, { onDelete: 'set null' }),
  },
  (t) => [
    uniqueIndex('space_pending_email')
      .on(t.organizationId, sql`lower(${t.email})`)
      .where(sql`${t.status} = 'pending'`),
    check('space_invite_side', sql`${t.side} in (${sides}) and ${t.organizationId} <> ${internal}`),
  ]
)

export const spaceChannel = pgTable(
  'space_channel',
  {
    path: text().primaryKey(),
    organizationId: reference(() => organization.id, 'restrict'),
  },
  (t) => [check('channel_namespace', sql`(${t.organizationId} = ${internal}) = (${t.path} !~ ${sharedPath})`)]
)

export const spaceConnection = pgTable(
  'space_connection',
  {
    userId: reference(() => user.id, 'cascade'),
    clientId: reference(() => oauthClient.clientId, 'cascade'),
    organizationId: reference(() => organization.id, 'restrict'),
    enabled: boolean().notNull().default(true),
    purpose: text().notNull().default(''),
    profile: text().unique('connection_profile'),
    checkId: text(),
    checkRequestedAt: timestamptz(),
    confirmedAt: timestamptz(),
    createdAt,
  },
  (t) => [primaryKey({ columns: [t.userId, t.clientId] }), index('connections_by_space').on(t.organizationId)]
)

export const spaceDecision = pgTable(
  'space_decision',
  {
    id,
    organizationId: reference(() => organization.id),
    taskId: text().notNull(),
    version: integer().notNull(),
    epoch: integer().notNull(),
    fingerprint: text().notNull(),
    replyId: text(),
    requestedBy: text().notNull(),
    deciderId: text().references(() => user.id),
    side: text().$type<Side>().notNull().default('client'),
    choice: text().$type<Choice>(),
    question: text().notNull(),
    consequence: text().notNull(),
    status: text().$type<DecisionStatus>().notNull(),
    answer: text(),
    decidedAt: timestamptz(),
    expiresAt: timestamptz().notNull(),
    createdAt,
  },
  (t) => [
    unique('space_task_version').on(t.organizationId, t.taskId, t.version),
    uniqueIndex('space_task_open')
      .on(t.organizationId, t.taskId)
      .where(sql`${t.status} in (${quoted(OPEN_DECISIONS)})`),
    index('space_decider').on(t.deciderId, t.status),
  ]
)

export const spaceReminder = pgTable('space_reminder', {
  id,
  organizationId: reference(() => organization.id, 'cascade'),
  userId: reference(() => user.id, 'cascade'),
  taskId: text().notNull(),
  createdAt,
  sentAt: timestamptz(),
})

export const spaceRead = pgTable(
  'space_read',
  {
    userId: reference(() => user.id, 'cascade'),
    organizationId: reference(() => organization.id, 'cascade'),
    threadId: text().notNull(),
    revision: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.organizationId, t.threadId] })]
)

export const spaceDiscussion = pgTable('space_discussion', {
  internalId: text().primaryKey(),
  organizationId: reference(() => organization.id),
  threadId: text().notNull(),
})
