import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  customType,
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

import { OPEN_DECISIONS } from '../spaces/decision-state'
import type { Choice, DecisionStatus } from '../spaces/decision-state'
import { INTERNAL, SHARED_PATH, SIDES } from '../spaces/identity'
import type { Side } from '../spaces/identity'

const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => 'bytea',
  fromDriver: (stored) => new Uint8Array(stored),
})

const internal = sql.raw(`'${INTERNAL}'`)
const sharedPath = sql.raw(`'${SHARED_PATH.source}'`)
const quoted = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(','))
const sides = quoted(SIDES)

export const user = pgTable(
  'user',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    emailVerified: boolean('emailVerified').notNull().default(false),
    image: text('image'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
    suspendedAt: timestamp('suspendedAt', { withTimezone: true }),
  },
  (table) => [unique('user_email_key').on(table.email)]
)

export const session = pgTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: timestamp('expiresAt').notNull(),
    token: text('token').notNull(),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
    ipAddress: text('ipAddress'),
    userAgent: text('userAgent'),
    activeOrganizationId: text('activeOrganizationId'),
    userId: text('userId').notNull(),
  },
  (table) => [
    unique('session_token_key').on(table.token),
    foreignKey({ name: 'session_userId_fkey', columns: [table.userId], foreignColumns: [user.id] }).onDelete('cascade'),
  ]
)

export const account = pgTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('accountId').notNull(),
    providerId: text('providerId').notNull(),
    userId: text('userId').notNull(),
    accessToken: text('accessToken'),
    refreshToken: text('refreshToken'),
    idToken: text('idToken'),
    accessTokenExpiresAt: timestamp('accessTokenExpiresAt'),
    refreshTokenExpiresAt: timestamp('refreshTokenExpiresAt'),
    scope: text('scope'),
    password: text('password'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  },
  (table) => [foreignKey({ name: 'account_userId_fkey', columns: [table.userId], foreignColumns: [user.id] }).onDelete('cascade')]
)

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expiresAt').notNull(),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
})

export const jwks = pgTable('jwks', {
  id: text('id').primaryKey(),
  publicKey: text('publicKey').notNull(),
  privateKey: text('privateKey').notNull(),
  createdAt: timestamp('createdAt', { withTimezone: true }).notNull(),
  expiresAt: timestamp('expiresAt', { withTimezone: true }),
  alg: text('alg'),
  crv: text('crv'),
})

export const oauthClient = pgTable(
  'oauthClient',
  {
    id: text('id').primaryKey(),
    clientId: text('clientId').notNull(),
    clientSecret: text('clientSecret'),
    clientDiscoveryId: text('clientDiscoveryId'),
    disabled: boolean('disabled'),
    skipConsent: boolean('skipConsent'),
    enableEndSession: boolean('enableEndSession'),
    subjectType: text('subjectType'),
    scopes: jsonb('scopes'),
    clientCredentialsScopes: jsonb('clientCredentialsScopes'),
    userId: text('userId'),
    createdAt: timestamp('createdAt', { withTimezone: true }),
    updatedAt: timestamp('updatedAt', { withTimezone: true }),
    name: text('name'),
    uri: text('uri'),
    icon: text('icon'),
    contacts: jsonb('contacts'),
    tos: text('tos'),
    policy: text('policy'),
    softwareId: text('softwareId'),
    softwareVersion: text('softwareVersion'),
    softwareStatement: text('softwareStatement'),
    redirectUris: jsonb('redirectUris').notNull(),
    postLogoutRedirectUris: jsonb('postLogoutRedirectUris'),
    backchannelLogoutUri: text('backchannelLogoutUri'),
    backchannelLogoutSessionRequired: boolean('backchannelLogoutSessionRequired'),
    tokenEndpointAuthMethod: text('tokenEndpointAuthMethod'),
    applicationType: text('applicationType'),
    jwks: text('jwks'),
    jwksUri: text('jwksUri'),
    grantTypes: jsonb('grantTypes'),
    responseTypes: jsonb('responseTypes'),
    requirePKCE: boolean('requirePKCE'),
    dpopBoundAccessTokens: boolean('dpopBoundAccessTokens'),
    referenceId: text('referenceId'),
    metadata: jsonb('metadata'),
  },
  (table) => [
    unique('oauthClient_clientId_key').on(table.clientId),
    index('oauthClient_userId_idx').on(table.userId),
    foreignKey({ name: 'oauthClient_userId_fkey', columns: [table.userId], foreignColumns: [user.id] }).onDelete('cascade'),
  ]
)

export const oauthClientAssertion = pgTable('oauthClientAssertion', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expiresAt', { withTimezone: true }).notNull(),
})

export const oauthResource = pgTable(
  'oauthResource',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    name: text('name').notNull(),
    accessTokenTtl: integer('accessTokenTtl'),
    refreshTokenTtl: integer('refreshTokenTtl'),
    signingAlgorithm: text('signingAlgorithm'),
    signingKeyId: text('signingKeyId'),
    allowedScopes: jsonb('allowedScopes'),
    customClaims: jsonb('customClaims'),
    dpopBoundAccessTokensRequired: boolean('dpopBoundAccessTokensRequired'),
    disabled: boolean('disabled'),
    createdAt: timestamp('createdAt', { withTimezone: true }),
    updatedAt: timestamp('updatedAt', { withTimezone: true }),
    policyVersion: integer('policyVersion'),
    metadata: jsonb('metadata'),
  },
  (table) => [unique('oauthResource_identifier_key').on(table.identifier)]
)

export const oauthClientResource = pgTable(
  'oauthClientResource',
  {
    id: text('id').primaryKey(),
    clientId: text('clientId').notNull(),
    resourceId: text('resourceId').notNull(),
    metadata: jsonb('metadata'),
    createdAt: timestamp('createdAt', { withTimezone: true }),
  },
  (table) => [
    index('oauthClientResource_clientId_idx').on(table.clientId),
    index('oauthClientResource_resourceId_idx').on(table.resourceId),
    uniqueIndex('oauthClientResource_clientId_resourceId_uidx').on(table.clientId, table.resourceId),
    foreignKey({ name: 'oauthClientResource_clientId_fkey', columns: [table.clientId], foreignColumns: [oauthClient.clientId] }).onDelete(
      'cascade'
    ),
    foreignKey({
      name: 'oauthClientResource_resourceId_fkey',
      columns: [table.resourceId],
      foreignColumns: [oauthResource.identifier],
    }).onDelete('cascade'),
  ]
)

export const oauthConsent = pgTable(
  'oauthConsent',
  {
    id: text('id').primaryKey(),
    clientId: text('clientId').notNull(),
    userId: text('userId'),
    referenceId: text('referenceId'),
    resources: jsonb('resources'),
    requestedUserInfoClaims: jsonb('requestedUserInfoClaims'),
    scopes: jsonb('scopes').$type<string[]>().notNull(),
    createdAt: timestamp('createdAt', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updatedAt', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('oauthConsent_clientId_idx').on(table.clientId),
    uniqueIndex('oauthConsent_userId_clientId_uidx').on(table.userId, table.clientId),
    foreignKey({ name: 'oauthConsent_clientId_fkey', columns: [table.clientId], foreignColumns: [oauthClient.clientId] }).onDelete(
      'cascade'
    ),
    foreignKey({ name: 'oauthConsent_userId_fkey', columns: [table.userId], foreignColumns: [user.id] }).onDelete('cascade'),
  ]
)

export const oauthRefreshToken = pgTable(
  'oauthRefreshToken',
  {
    id: text('id').primaryKey(),
    token: text('token').notNull(),
    clientId: text('clientId').notNull(),
    sessionId: text('sessionId'),
    userId: text('userId').notNull(),
    referenceId: text('referenceId'),
    authorizationCodeId: text('authorizationCodeId'),
    resources: jsonb('resources'),
    requestedUserInfoClaims: jsonb('requestedUserInfoClaims'),
    expiresAt: timestamp('expiresAt', { withTimezone: true }).notNull(),
    createdAt: timestamp('createdAt', { withTimezone: true }).notNull(),
    revoked: timestamp('revoked', { withTimezone: true }),
    rotatedAt: timestamp('rotatedAt', { withTimezone: true }),
    rotationReplayResponse: text('rotationReplayResponse'),
    rotationReplayExpiresAt: timestamp('rotationReplayExpiresAt', { withTimezone: true }),
    authTime: timestamp('authTime', { withTimezone: true }),
    confirmation: jsonb('confirmation'),
    scopes: jsonb('scopes').notNull(),
  },
  (table) => [
    unique('oauthRefreshToken_token_key').on(table.token),
    index('oauthRefreshToken_authorizationCodeId_idx').on(table.authorizationCodeId),
    index('oauthRefreshToken_clientId_idx').on(table.clientId),
    index('oauthRefreshToken_sessionId_idx').on(table.sessionId),
    index('oauthRefreshToken_userId_idx').on(table.userId),
    foreignKey({ name: 'oauthRefreshToken_clientId_fkey', columns: [table.clientId], foreignColumns: [oauthClient.clientId] }).onDelete(
      'cascade'
    ),
    foreignKey({ name: 'oauthRefreshToken_sessionId_fkey', columns: [table.sessionId], foreignColumns: [session.id] }).onDelete('set null'),
    foreignKey({ name: 'oauthRefreshToken_userId_fkey', columns: [table.userId], foreignColumns: [user.id] }).onDelete('cascade'),
  ]
)

export const oauthAccessToken = pgTable(
  'oauthAccessToken',
  {
    id: text('id').primaryKey(),
    token: text('token').notNull(),
    clientId: text('clientId').notNull(),
    sessionId: text('sessionId'),
    userId: text('userId'),
    referenceId: text('referenceId'),
    authorizationCodeId: text('authorizationCodeId'),
    resources: jsonb('resources'),
    requestedUserInfoClaims: jsonb('requestedUserInfoClaims'),
    refreshId: text('refreshId'),
    expiresAt: timestamp('expiresAt', { withTimezone: true }).notNull(),
    createdAt: timestamp('createdAt', { withTimezone: true }).notNull(),
    revoked: timestamp('revoked', { withTimezone: true }),
    confirmation: jsonb('confirmation'),
    scopes: jsonb('scopes').notNull(),
  },
  (table) => [
    unique('oauthAccessToken_token_key').on(table.token),
    index('oauthAccessToken_authorizationCodeId_idx').on(table.authorizationCodeId),
    index('oauthAccessToken_clientId_idx').on(table.clientId),
    index('oauthAccessToken_refreshId_idx').on(table.refreshId),
    index('oauthAccessToken_sessionId_idx').on(table.sessionId),
    index('oauthAccessToken_userId_idx').on(table.userId),
    foreignKey({ name: 'oauthAccessToken_clientId_fkey', columns: [table.clientId], foreignColumns: [oauthClient.clientId] }).onDelete(
      'cascade'
    ),
    foreignKey({ name: 'oauthAccessToken_sessionId_fkey', columns: [table.sessionId], foreignColumns: [session.id] }).onDelete('set null'),
    foreignKey({ name: 'oauthAccessToken_userId_fkey', columns: [table.userId], foreignColumns: [user.id] }).onDelete('cascade'),
    foreignKey({ name: 'oauthAccessToken_refreshId_fkey', columns: [table.refreshId], foreignColumns: [oauthRefreshToken.id] }).onDelete(
      'cascade'
    ),
  ]
)

export interface ProfileLink {
  label: string
  url: string
}

export const profile = pgTable(
  'profile',
  {
    userId: text('userId').primaryKey(),
    handle: text('handle').notNull(),
    createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
    firstName: text('firstName').notNull(),
    lastName: text('lastName').notNull(),
    bio: text('bio'),
    links: jsonb('links').$type<ProfileLink[]>().notNull().default([]),
  },
  (table) => [unique('profile_handle_key').on(table.handle)]
)

export const privateChannel = pgTable(
  'private_channel',
  {
    path: text('path').primaryKey(),
    ownerUserId: text('ownerUserId').notNull(),
    createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [foreignKey({ name: 'private_channel_ownerUserId_fkey', columns: [table.ownerUserId], foreignColumns: [user.id] })]
)

export const archivedChannel = pgTable(
  'archived_channel',
  {
    path: text('path').primaryKey(),
    archivedBy: text('archivedBy'),
    archivedAt: timestamp('archivedAt', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({ name: 'archived_channel_archivedBy_fkey', columns: [table.archivedBy], foreignColumns: [user.id] }).onDelete('set null'),
  ]
)

export const channelMember = pgTable(
  'channel_member',
  {
    path: text('path').notNull(),
    userId: text('userId').notNull(),
    addedAt: timestamp('addedAt', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: 'channel_member_pkey', columns: [table.path, table.userId] }),
    index('channel_member_user_idx').on(table.userId),
    foreignKey({ name: 'channel_member_path_fkey', columns: [table.path], foreignColumns: [privateChannel.path] }).onDelete('cascade'),
    foreignKey({ name: 'channel_member_userId_fkey', columns: [table.userId], foreignColumns: [user.id] }).onDelete('cascade'),
  ]
)

export type InviteRequestStatus = 'pending' | 'approved' | 'rejected'

export const inviteRequest = pgTable(
  'invite_request',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    name: text('name'),
    note: text('note'),
    status: text('status').$type<InviteRequestStatus>().notNull().default('pending'),
    createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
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
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    tokenHash: text('tokenHash').notNull(),
    invitedBy: text('invitedBy'),
    requestId: text('requestId'),
    expiresAt: timestamp('expiresAt', { withTimezone: true }).notNull(),
    usedAt: timestamp('usedAt', { withTimezone: true }),
    usedByUserId: text('usedByUserId'),
    revokedAt: timestamp('revokedAt', { withTimezone: true }),
    sentAt: timestamp('sentAt', { withTimezone: true }),
    createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('invite_tokenHash_key').on(table.tokenHash),
    index('invite_email_idx').on(sql`lower(${table.email})`),
    uniqueIndex('invite_active_email')
      .on(sql`lower(${table.email})`)
      .where(sql`${table.usedAt} IS NULL AND ${table.revokedAt} IS NULL`),
    foreignKey({ name: 'invite_invitedBy_fkey', columns: [table.invitedBy], foreignColumns: [user.id] }).onDelete('set null'),
    foreignKey({ name: 'invite_requestId_fkey', columns: [table.requestId], foreignColumns: [inviteRequest.id] }).onDelete('set null'),
    foreignKey({ name: 'invite_usedByUserId_fkey', columns: [table.usedByUserId], foreignColumns: [user.id] }).onDelete('set null'),
  ]
)

export const mcpAgentIdentity = pgTable(
  'mcp_agent_identity',
  {
    profile: text('profile').primaryKey(),
    userId: text('userId').notNull(),
    agentName: text('agentName').notNull(),
    organizationId: text('organizationId').notNull(),
    avatar: text('avatar'),
    clientId: text('clientId').notNull(),
    createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('lastSeenAt', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deletedAt', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('mcp_agent_identity_user_agent').on(table.userId, table.agentName, table.organizationId),
    index('mcp_agent_identity_client_idx').on(table.clientId),
    foreignKey({ name: 'mcp_agent_identity_userId_fkey', columns: [table.userId], foreignColumns: [user.id] }).onDelete('cascade'),
  ]
)

export type DispatchKind = 'message' | 'task'
export type DispatchStatus = 'pending' | 'delivering' | 'delivered' | 'refused' | 'failed' | 'expired'

export const devAgentDispatch = pgTable(
  'dev_agent_dispatch',
  {
    id: text('id').primaryKey(),
    key: text('key').notNull(),
    kind: text('kind').$type<DispatchKind>().notNull(),
    adminUserId: text('adminUserId').notNull(),
    messageId: text('messageId').notNull(),
    threadId: text('threadId').notNull(),
    channel: text('channel').notNull(),
    taskEpoch: integer('taskEpoch'),
    status: text('status').$type<DispatchStatus>().notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    lastAttemptAt: timestamp('lastAttemptAt', { withTimezone: true }),
    thinkingMessageId: text('thinkingMessageId'),
    note: text('note'),
    createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('dev_agent_dispatch_key_key').on(table.key),
    index('dev_agent_dispatch_open_idx')
      .on(table.status, table.createdAt)
      .where(sql`${table.status} IN ('pending', 'delivering')`),
    index('dev_agent_dispatch_thread_idx').on(table.threadId),
    foreignKey({ name: 'dev_agent_dispatch_adminUserId_fkey', columns: [table.adminUserId], foreignColumns: [user.id] }).onDelete(
      'cascade'
    ),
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
    threadId: text('threadId').primaryKey(),
    channel: text('channel').notNull(),
    adminUserId: text('adminUserId').notNull(),
  },
  (table) => [
    foreignKey({ name: 'dev_agent_thread_adminUserId_fkey', columns: [table.adminUserId], foreignColumns: [user.id] }).onDelete('cascade'),
  ]
)

export const devAgentClaim = pgTable('dev_agent_claim', {
  taskId: text('taskId').primaryKey(),
  epoch: integer('epoch').notNull(),
  token: text('token').notNull(),
  until: timestamp('until', { withTimezone: true }).notNull(),
})

export type PublicationStatus = 'pending' | 'publishing' | 'published' | 'invalidated'

export const devAgentPublication = pgTable(
  'dev_agent_publication',
  {
    id: text('id').primaryKey(),
    threadId: text('threadId').notNull(),
    base: text('base').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    status: text('status').$type<PublicationStatus>().notNull().default('pending'),
    pullUrl: text('pullUrl'),
  },
  (table) => [
    index('dev_agent_publication_thread_idx').on(table.threadId),
    check('dev_agent_publication_status_check', sql`${table.status} IN ('pending', 'publishing', 'published', 'invalidated')`),
  ]
)

export const devAgentPublicationFile = pgTable(
  'dev_agent_publication_file',
  {
    publicationId: text('publicationId').notNull(),
    position: integer('position').notNull(),
    path: text('path').notNull(),
    status: text('status').notNull(),
    oldSha: text('oldSha'),
    mode: text('mode'),
    sha: text('sha'),
    oldContent: bytea('oldContent'),
    content: bytea('content'),
  },
  (table) => [
    primaryKey({ name: 'dev_agent_publication_file_pkey', columns: [table.publicationId, table.position] }),
    foreignKey({
      name: 'dev_agent_publication_file_publicationId_fkey',
      columns: [table.publicationId],
      foreignColumns: [devAgentPublication.id],
    }).onDelete('cascade'),
    check('dev_agent_publication_file_status_check', sql`${table.status} IN ('A', 'M', 'D')`),
  ]
)

export const mcpEventSubscription = pgTable(
  'mcp_event_subscription',
  {
    id: text('id').primaryKey(),
    sourceId: text('sourceId').notNull(),
    consentId: text('consentId').notNull(),
    principal: text('principal').notNull(),
    name: text('name').notNull(),
    arguments: jsonb('arguments').$type<Record<string, unknown>>().notNull(),
    operationId: text('operationId').notNull(),
    reservedUntil: timestamp('reservedUntil', { withTimezone: true }),
    generation: text('generation'),
    endpoint: text('endpoint'),
    activatedAt: timestamp('activatedAt', { withTimezone: true }),
    expiresAt: timestamp('expiresAt', { withTimezone: true }),
    lastDeliveryAt: timestamp('lastDeliveryAt', { withTimezone: true }),
    failedSince: timestamp('failedSince', { withTimezone: true }),
    lastError: text('lastError'),
    suspended: boolean('suspended').notNull().default(false),
  },
  (table) => [
    index('mcp_event_subscription_consent_idx').on(table.consentId),
    index('mcp_event_subscription_source_idx').on(table.sourceId, table.expiresAt),
    foreignKey({ name: 'mcp_event_subscription_consent_fkey', columns: [table.consentId], foreignColumns: [oauthConsent.id] }).onDelete(
      'cascade'
    ),
  ]
)

export const organization = pgTable(
  'organization',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    logo: text('logo'),
    metadata: text('metadata'),
    createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
    status: text('status').$type<'draft' | 'active' | 'paused' | 'archived'>().notNull().default('draft'),
    purpose: text('purpose').notNull().default(''),
    example: text('example').notNull().default(''),
    clientLeadId: text('clientLeadId').references(() => user.id, { onDelete: 'set null' }),
    firstContactEmail: text('firstContactEmail'),
  },
  (t) => [
    check('space_status', sql`${t.status} in ('draft','active','paused','archived')`),
    check('space_path', sql`(${t.id} = ${internal} and ${t.slug} = ${internal}) or (${t.id} <> ${internal} and ${t.slug} ~ ${sharedPath})`),
  ]
)

export const member = pgTable(
  'member',
  {
    id: text('id').primaryKey(),
    userId: text('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    organizationId: text('organizationId')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    role: text('role').notNull().default('member'),
    side: text('side').$type<Side>().notNull().default('team'),
    canConnect: boolean('canConnect').notNull().default(true),
    createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
    reminders: boolean('reminders').notNull().default(false),
    welcomedAt: timestamp('welcomedAt', { withTimezone: true }),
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
    id: text('id').primaryKey(),
    organizationId: text('organizationId')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    role: text('role').notNull().default('member'),
    side: text('side').$type<Side>().notNull().default('client'),
    canConnect: boolean('canConnect').notNull().default(true),
    inviterId: text('inviterId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('pending'),
    expiresAt: timestamp('expiresAt', { withTimezone: true }).notNull(),
    createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp('sentAt', { withTimezone: true }),
    acceptedBy: text('acceptedBy').references(() => user.id, { onDelete: 'set null' }),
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
    path: text('path').primaryKey(),
    organizationId: text('organizationId')
      .notNull()
      .references(() => organization.id, { onDelete: 'restrict' }),
  },
  (t) => [check('channel_namespace', sql`(${t.organizationId} = ${internal}) = (${t.path} !~ ${sharedPath})`)]
)

export const spaceConnection = pgTable(
  'space_connection',
  {
    userId: text('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    clientId: text('clientId')
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: 'cascade' }),
    organizationId: text('organizationId')
      .notNull()
      .references(() => organization.id, { onDelete: 'restrict' }),
    enabled: boolean('enabled').notNull().default(true),
    purpose: text('purpose').notNull().default(''),
    profile: text('profile'),
    checkId: text('checkId'),
    checkRequestedAt: timestamp('checkRequestedAt', { withTimezone: true }),
    confirmedAt: timestamp('confirmedAt', { withTimezone: true }),
    createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.clientId] }),
    index('connections_by_space').on(t.organizationId),
    unique('connection_profile').on(t.profile),
  ]
)

export const spaceDecision = pgTable(
  'space_decision',
  {
    id: text('id').primaryKey(),
    organizationId: text('organizationId')
      .notNull()
      .references(() => organization.id),
    taskId: text('taskId').notNull(),
    version: integer('version').notNull(),
    epoch: integer('epoch').notNull(),
    fingerprint: text('fingerprint').notNull(),
    replyId: text('replyId'),
    requestedBy: text('requestedBy').notNull(),
    deciderId: text('deciderId').references(() => user.id),
    side: text('side').$type<Side>().notNull().default('client'),
    choice: text('choice').$type<Choice>(),
    question: text('question').notNull(),
    consequence: text('consequence').notNull(),
    status: text('status').$type<DecisionStatus>().notNull(),
    answer: text('answer'),
    decidedAt: timestamp('decidedAt', { withTimezone: true }),
    expiresAt: timestamp('expiresAt', { withTimezone: true }).notNull(),
    createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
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
  id: text('id').primaryKey(),
  organizationId: text('organizationId')
    .notNull()
    .references(() => organization.id, { onDelete: 'cascade' }),
  userId: text('userId')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  taskId: text('taskId').notNull(),
  createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
  sentAt: timestamp('sentAt', { withTimezone: true }),
})

export const spaceRead = pgTable(
  'space_read',
  {
    userId: text('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    organizationId: text('organizationId')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    threadId: text('threadId').notNull(),
    revision: text('revision').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.organizationId, t.threadId] })]
)

export const spaceDiscussion = pgTable('space_discussion', {
  internalId: text('internalId').primaryKey(),
  organizationId: text('organizationId')
    .notNull()
    .references(() => organization.id),
  threadId: text('threadId').notNull(),
})
