import { sql } from 'drizzle-orm'
import { boolean, index, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'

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
    createdAt: timestamp('createdAt').notNull().defaultNow(),
  },
  (table) => [index('invite_email_idx').on(sql`lower(${table.email})`)],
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
    clientId: text('clientId'),
    createdAt: timestamp('createdAt').notNull().defaultNow(),
    lastSeenAt: timestamp('lastSeenAt').notNull().defaultNow(),
  },
  (table) => [uniqueIndex('mcp_agent_identity_user_agent').on(table.userId, table.agentName)],
)
