import { sql } from 'drizzle-orm'
import { boolean, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('emailVerified').notNull().default(false),
  image: text('image'),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  // admin() plugin
  role: text('role'),
  banned: boolean('banned').default(false),
  banReason: text('banReason'),
  banExpires: timestamp('banExpires'),
})

export const session = pgTable('session', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expiresAt').notNull(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
  ipAddress: text('ipAddress'),
  userAgent: text('userAgent'),
  userId: text('userId')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  // admin() plugin
  impersonatedBy: text('impersonatedBy'),
})

export const account = pgTable('account', {
  id: text('id').primaryKey(),
  accountId: text('accountId').notNull(),
  providerId: text('providerId').notNull(),
  userId: text('userId')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('accessToken'),
  refreshToken: text('refreshToken'),
  idToken: text('idToken'),
  accessTokenExpiresAt: timestamp('accessTokenExpiresAt'),
  refreshTokenExpiresAt: timestamp('refreshTokenExpiresAt'),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
})

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expiresAt').notNull(),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
})

export interface ProfileLink {
  label: string
  url: string
}

// handle is the Board identity: every message a person writes is team.as(handle).
export const profile = pgTable('profile', {
  userId: text('userId').primaryKey(),
  handle: text('handle').notNull().unique(),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  firstName: text('firstName'),
  lastName: text('lastName'),
  bio: text('bio'),
  links: jsonb('links').$type<ProfileLink[]>().notNull().default([]),
  onboardedAt: timestamp('onboardedAt'),
})

export const privateChannel = pgTable('private_channel', {
  path: text('path').primaryKey(),
  ownerUserId: text('ownerUserId')
    .notNull()
    .references(() => user.id),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
})

export const channelMember = pgTable(
  'channel_member',
  {
    path: text('path')
      .notNull()
      .references(() => privateChannel.path, { onDelete: 'cascade' }),
    userId: text('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    addedAt: timestamp('addedAt').notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.path, table.userId] })],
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
    decidedBy: text('decidedBy').references(() => user.id, { onDelete: 'set null' }),
  },
  (table) => [uniqueIndex('invite_request_pending_email').on(sql`lower(${table.email})`).where(sql`${table.status} = 'pending'`)],
)

// Only the sha256 of the token is stored; the token itself exists only in the emailed link.
export const invite = pgTable(
  'invite',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    tokenHash: text('tokenHash').notNull().unique(),
    invitedBy: text('invitedBy').references(() => user.id, { onDelete: 'set null' }),
    requestId: text('requestId').references(() => inviteRequest.id, { onDelete: 'set null' }),
    expiresAt: timestamp('expiresAt').notNull(),
    usedAt: timestamp('usedAt'),
    usedByUserId: text('usedByUserId').references(() => user.id, { onDelete: 'set null' }),
    revokedAt: timestamp('revokedAt'),
    // When the email with the link was accepted for delivery; null while it could not be sent.
    sentAt: timestamp('sentAt'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [
    index('invite_email_idx').on(sql`lower(${table.email})`),
    // At most one invite per address that is neither used nor revoked: concurrent issuers cannot
    // leave two working links.
    uniqueIndex('invite_active_email').on(sql`lower(${table.email})`).where(sql`${table.usedAt} IS NULL AND ${table.revokedAt} IS NULL`),
  ],
)

// An external agent connected over MCP writes on the Board as `profile`, on behalf of `userId`.
export const mcpAgentIdentity = pgTable(
  'mcp_agent_identity',
  {
    profile: text('profile').primaryKey(),
    userId: text('userId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    agentName: text('agentName').notNull(),
    avatar: text('avatar'),
    /** The one OAuth client that writes as this identity (scripts/create-mcp-tables.cjs). */
    clientId: text('clientId'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    lastSeenAt: timestamp('lastSeenAt').notNull().defaultNow(),
    /** Soft delete: the profile keeps its attribution on old messages, but leaves directories. */
    deletedAt: timestamp('deletedAt'),
  },
  (table) => [uniqueIndex('mcp_agent_identity_user_agent').on(table.userId, table.agentName), index('mcp_agent_identity_client_idx').on(table.clientId)],
)

// The developer agent's authority (scripts/create-dev-agent-tables.cjs, lib/dev-agent/records.ts):
// what the administrator asked Dev to do, consumed once; the threads they opened to it; the claims it holds.
export const devAgentDispatch = pgTable(
  'dev_agent_dispatch',
  {
    id: text('id').primaryKey(),
    key: text('key').notNull().unique(),
    kind: text('kind').notNull(),
    adminUserId: text('adminUserId')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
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
    index('dev_agent_dispatch_open_idx').on(table.status, table.createdAt).where(sql`${table.status} IN ('pending', 'delivering')`),
    index('dev_agent_dispatch_thread_idx').on(table.threadId),
  ],
)

export const devAgentThread = pgTable('dev_agent_thread', {
  threadId: text('threadId').primaryKey(),
  channel: text('channel').notNull(),
  adminUserId: text('adminUserId')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
})

export const devAgentClaim = pgTable(
  'dev_agent_claim',
  {
    taskId: text('taskId').primaryKey(),
    threadId: text('threadId').notNull(),
    dispatchId: text('dispatchId').references(() => devAgentDispatch.id, { onDelete: 'set null' }),
    epoch: integer('epoch').notNull(),
    token: text('token').notNull(),
    until: timestamp('until', { withTimezone: true }).notNull(),
    leaseSeconds: integer('leaseSeconds').notNull(),
    createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('dev_agent_claim_thread_idx').on(table.threadId)],
)
