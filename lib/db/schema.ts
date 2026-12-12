// The whole database, as Drizzle Kit migrates it (drizzle.config.ts, drizzle/): `pnpm db:generate` after
// every change. Constraints are named the way Postgres names them (`<table>_<column>_fkey`, `_key`, `_pkey`).
import { sql } from 'drizzle-orm'
import { boolean, check, customType, foreignKey, index, integer, jsonb, pgTable, primaryKey, text, timestamp, unique, uniqueIndex } from 'drizzle-orm/pg-core'

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' })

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
    // admin() plugin
    role: text('role'),
    banned: boolean('banned').default(false),
    banReason: text('banReason'),
    banExpires: timestamp('banExpires'),
  },
  (table) => [unique('user_email_key').on(table.email)],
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
    userId: text('userId').notNull(),
    // admin() plugin
    impersonatedBy: text('impersonatedBy'),
  },
  (table) => [
    unique('session_token_key').on(table.token),
    foreignKey({ name: 'session_userId_fkey', columns: [table.userId], foreignColumns: [user.id] }).onDelete('cascade'),
  ],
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
  (table) => [foreignKey({ name: 'account_userId_fkey', columns: [table.userId], foreignColumns: [user.id] }).onDelete('cascade')],
)

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expiresAt').notNull(),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
})

// jwt() plugin: the keys the OAuth provider signs tokens with.
export const jwks = pgTable('jwks', {
  id: text('id').primaryKey(),
  publicKey: text('publicKey').notNull(),
  privateKey: text('privateKey').notNull(),
  createdAt: timestamp('createdAt', { withTimezone: true }).notNull(),
  expiresAt: timestamp('expiresAt', { withTimezone: true }),
  alg: text('alg'),
  crv: text('crv'),
})

// @better-auth/oauth-provider. Better Auth reads and writes these through its own adapter (lib/auth.ts);
// they are here so migrations create them. The trigger that ends a grant's tokens is in drizzle/0001.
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
  ],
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
  (table) => [unique('oauthResource_identifier_key').on(table.identifier)],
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
    foreignKey({ name: 'oauthClientResource_clientId_fkey', columns: [table.clientId], foreignColumns: [oauthClient.clientId] }).onDelete('cascade'),
    foreignKey({ name: 'oauthClientResource_resourceId_fkey', columns: [table.resourceId], foreignColumns: [oauthResource.identifier] }).onDelete('cascade'),
  ],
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
    scopes: jsonb('scopes').notNull(),
    createdAt: timestamp('createdAt', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updatedAt', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('oauthConsent_clientId_idx').on(table.clientId),
    uniqueIndex('oauthConsent_userId_clientId_uidx').on(table.userId, table.clientId),
    foreignKey({ name: 'oauthConsent_clientId_fkey', columns: [table.clientId], foreignColumns: [oauthClient.clientId] }).onDelete('cascade'),
    foreignKey({ name: 'oauthConsent_userId_fkey', columns: [table.userId], foreignColumns: [user.id] }).onDelete('cascade'),
  ],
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
    foreignKey({ name: 'oauthRefreshToken_clientId_fkey', columns: [table.clientId], foreignColumns: [oauthClient.clientId] }).onDelete('cascade'),
    foreignKey({ name: 'oauthRefreshToken_sessionId_fkey', columns: [table.sessionId], foreignColumns: [session.id] }).onDelete('set null'),
    foreignKey({ name: 'oauthRefreshToken_userId_fkey', columns: [table.userId], foreignColumns: [user.id] }).onDelete('cascade'),
  ],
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
    foreignKey({ name: 'oauthAccessToken_clientId_fkey', columns: [table.clientId], foreignColumns: [oauthClient.clientId] }).onDelete('cascade'),
    foreignKey({ name: 'oauthAccessToken_sessionId_fkey', columns: [table.sessionId], foreignColumns: [session.id] }).onDelete('set null'),
    foreignKey({ name: 'oauthAccessToken_userId_fkey', columns: [table.userId], foreignColumns: [user.id] }).onDelete('cascade'),
    foreignKey({ name: 'oauthAccessToken_refreshId_fkey', columns: [table.refreshId], foreignColumns: [oauthRefreshToken.id] }).onDelete('cascade'),
  ],
)

export interface ProfileLink {
  label: string
  url: string
}

// handle is the Board identity: every message a person writes is team.as(handle).
export const profile = pgTable(
  'profile',
  {
    userId: text('userId').primaryKey(),
    handle: text('handle').notNull(),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    firstName: text('firstName'),
    lastName: text('lastName'),
    bio: text('bio'),
    links: jsonb('links').$type<ProfileLink[]>().notNull().default([]),
    onboardedAt: timestamp('onboardedAt'),
  },
  (table) => [unique('profile_handle_key').on(table.handle)],
)

// The owner reference has no cascade on purpose: deleting the row would silently turn a private channel public.
export const privateChannel = pgTable(
  'private_channel',
  {
    path: text('path').primaryKey(),
    ownerUserId: text('ownerUserId').notNull(),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [foreignKey({ name: 'private_channel_ownerUserId_fkey', columns: [table.ownerUserId], foreignColumns: [user.id] })],
)

// A channel the administrator archived: Board can't delete channels, so the app hides it and refuses
// every read and write in it, on the web and over MCP, until it is restored.
export const archivedChannel = pgTable(
  'archived_channel',
  {
    path: text('path').primaryKey(),
    archivedBy: text('archivedBy'),
    archivedAt: timestamp('archivedAt').notNull().defaultNow(),
  },
  (table) => [foreignKey({ name: 'archived_channel_archivedBy_fkey', columns: [table.archivedBy], foreignColumns: [user.id] }).onDelete('set null')],
)

export const channelMember = pgTable(
  'channel_member',
  {
    path: text('path').notNull(),
    userId: text('userId').notNull(),
    addedAt: timestamp('addedAt').notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: 'channel_member_pkey', columns: [table.path, table.userId] }),
    index('channel_member_user_idx').on(table.userId),
    foreignKey({ name: 'channel_member_path_fkey', columns: [table.path], foreignColumns: [privateChannel.path] }).onDelete('cascade'),
    foreignKey({ name: 'channel_member_userId_fkey', columns: [table.userId], foreignColumns: [user.id] }).onDelete('cascade'),
  ],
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
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    decidedAt: timestamp('decidedAt'),
    decidedBy: text('decidedBy'),
  },
  (table) => [
    uniqueIndex('invite_request_pending_email').on(sql`lower(${table.email})`).where(sql`${table.status} = 'pending'`),
    foreignKey({ name: 'invite_request_decidedBy_fkey', columns: [table.decidedBy], foreignColumns: [user.id] }).onDelete('set null'),
    check('invite_request_status_check', sql`${table.status} IN ('pending', 'approved', 'rejected')`),
  ],
)

// Only the sha256 of the token is stored; the token itself exists only in the emailed link.
export const invite = pgTable(
  'invite',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    tokenHash: text('tokenHash').notNull(),
    invitedBy: text('invitedBy'),
    requestId: text('requestId'),
    expiresAt: timestamp('expiresAt').notNull(),
    usedAt: timestamp('usedAt'),
    usedByUserId: text('usedByUserId'),
    revokedAt: timestamp('revokedAt'),
    // When the email with the link was accepted for delivery; null while it could not be sent.
    sentAt: timestamp('sentAt'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [
    unique('invite_tokenHash_key').on(table.tokenHash),
    index('invite_email_idx').on(sql`lower(${table.email})`),
    // At most one invite per address that is neither used nor revoked: concurrent issuers cannot
    // leave two working links.
    uniqueIndex('invite_active_email').on(sql`lower(${table.email})`).where(sql`${table.usedAt} IS NULL AND ${table.revokedAt} IS NULL`),
    foreignKey({ name: 'invite_invitedBy_fkey', columns: [table.invitedBy], foreignColumns: [user.id] }).onDelete('set null'),
    foreignKey({ name: 'invite_requestId_fkey', columns: [table.requestId], foreignColumns: [inviteRequest.id] }).onDelete('set null'),
    foreignKey({ name: 'invite_usedByUserId_fkey', columns: [table.usedByUserId], foreignColumns: [user.id] }).onDelete('set null'),
  ],
)

// An external agent connected over MCP writes on the Board as `profile`, on behalf of `userId`.
export const mcpAgentIdentity = pgTable(
  'mcp_agent_identity',
  {
    profile: text('profile').primaryKey(),
    userId: text('userId').notNull(),
    agentName: text('agentName').notNull(),
    avatar: text('avatar'),
    /** The one OAuth client that writes as this identity. */
    clientId: text('clientId'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    lastSeenAt: timestamp('lastSeenAt').notNull().defaultNow(),
    /** Soft delete: the profile keeps its attribution on old messages, but leaves directories. */
    deletedAt: timestamp('deletedAt'),
  },
  (table) => [
    uniqueIndex('mcp_agent_identity_user_agent').on(table.userId, table.agentName),
    index('mcp_agent_identity_client_idx').on(table.clientId),
    foreignKey({ name: 'mcp_agent_identity_userId_fkey', columns: [table.userId], foreignColumns: [user.id] }).onDelete('cascade'),
  ],
)

// The developer agent's authority (lib/dev-agent/records.ts): what the administrator asked Dev to do,
// consumed once; the threads they opened to it; the claims it holds; the pull requests it prepared.
export const devAgentDispatch = pgTable(
  'dev_agent_dispatch',
  {
    id: text('id').primaryKey(),
    key: text('key').notNull(),
    kind: text('kind').notNull(),
    adminUserId: text('adminUserId').notNull(),
    messageId: text('messageId').notNull(),
    threadId: text('threadId').notNull(),
    channel: text('channel').notNull(),
    taskEpoch: integer('taskEpoch'),
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    lastAttemptAt: timestamp('lastAttemptAt', { withTimezone: true }),
    consumedAt: timestamp('consumedAt', { withTimezone: true }),
    thinkingMessageId: text('thinkingMessageId'),
    note: text('note'),
    createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('dev_agent_dispatch_key_key').on(table.key),
    index('dev_agent_dispatch_open_idx').on(table.status, table.createdAt).where(sql`${table.status} IN ('pending', 'delivering')`),
    index('dev_agent_dispatch_thread_idx').on(table.threadId),
    foreignKey({ name: 'dev_agent_dispatch_adminUserId_fkey', columns: [table.adminUserId], foreignColumns: [user.id] }).onDelete('cascade'),
    check('dev_agent_dispatch_kind_check', sql`${table.kind} IN ('message', 'task')`),
    check('dev_agent_dispatch_status_check', sql`${table.status} IN ('pending', 'delivering', 'delivered', 'refused', 'failed', 'expired')`),
  ],
)

export const devAgentThread = pgTable(
  'dev_agent_thread',
  {
    threadId: text('threadId').primaryKey(),
    channel: text('channel').notNull(),
    adminUserId: text('adminUserId').notNull(),
    createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [foreignKey({ name: 'dev_agent_thread_adminUserId_fkey', columns: [table.adminUserId], foreignColumns: [user.id] }).onDelete('cascade')],
)

export const devAgentClaim = pgTable(
  'dev_agent_claim',
  {
    taskId: text('taskId').primaryKey(),
    threadId: text('threadId').notNull(),
    dispatchId: text('dispatchId'),
    epoch: integer('epoch').notNull(),
    token: text('token').notNull(),
    until: timestamp('until', { withTimezone: true }).notNull(),
    leaseSeconds: integer('leaseSeconds').notNull(),
    createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('dev_agent_claim_thread_idx').on(table.threadId),
    foreignKey({ name: 'dev_agent_claim_dispatchId_fkey', columns: [table.dispatchId], foreignColumns: [devAgentDispatch.id] }).onDelete('set null'),
  ],
)

export const devAgentPublication = pgTable(
  'dev_agent_publication',
  {
    id: text('id').primaryKey(),
    threadId: text('threadId').notNull(),
    base: text('base').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    status: text('status').notNull().default('pending'),
    pullUrl: text('pullUrl'),
    createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('dev_agent_publication_thread_idx').on(table.threadId),
    check('dev_agent_publication_status_check', sql`${table.status} IN ('pending', 'published', 'invalidated')`),
  ],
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
    foreignKey({ name: 'dev_agent_publication_file_publicationId_fkey', columns: [table.publicationId], foreignColumns: [devAgentPublication.id] }).onDelete('cascade'),
    check('dev_agent_publication_file_status_check', sql`${table.status} IN ('A', 'M', 'D')`),
  ],
)

// One Vercel Connect subscription per configured Board. Keep its ownership binding for
// explicit teardown even if the administrator's account has since been deleted.
export const mcpEventSource = pgTable('mcp_event_source', {
  key: text('key').primaryKey(),
  ownerId: text('ownerId').notNull(),
  intentId: text('intentId').notNull(),
  connectorId: text('connectorId'),
  subscriptionId: text('subscriptionId'),
  status: text('status').notNull(),
  expiresAt: timestamp('expiresAt', { withTimezone: true }),
  updatedAt: timestamp('updatedAt', { withTimezone: true }).notNull().defaultNow(),
})

// A reservation fences a pending endpoint challenge. The old verified endpoint
// stays live until the replacement proves consent. Neither URL nor secret is plaintext.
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
    foreignKey({ name: 'mcp_event_subscription_consent_fkey', columns: [table.consentId], foreignColumns: [oauthConsent.id] }).onDelete('cascade'),
  ],
)
