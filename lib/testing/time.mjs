import { change } from './database.mjs'

export const endInviteCooldown = change(`UPDATE invite SET "createdAt" = timestamp '2000-01-01' WHERE email = $1`)

export const expireInvite = change(`UPDATE invite SET "expiresAt" = timestamp '2000-01-01' WHERE email = $1`)

export const ageInviteRequests = change(`UPDATE invite_request SET "createdAt" = now() - interval '61 minutes'`)

export const expireSignInCodes = change(`UPDATE verification SET "expiresAt" = now() - interval '1 minute'`)

export const expireSubscription = change('UPDATE mcp_event_subscription SET "expiresAt" = now() WHERE id = $1')

export const ageCallbackProof = change(`UPDATE mcp_event_subscription SET "activatedAt" = now() - interval '2 hours' WHERE id = $1`)

export const expireDeliveryCheck = change(
  `UPDATE space_connection SET "checkRequestedAt" = now() - interval '11 minutes' WHERE "clientId" = $1`
)

export const expireSpaceInvitation = change(`UPDATE invitation SET "expiresAt" = now() - interval '1 minute' WHERE id = $1`)

export const expireDecision = change(`UPDATE space_decision SET "expiresAt" = now() - interval '10 seconds' WHERE id = $1`)

export const makeRemindersDue = change(`UPDATE space_reminder SET "createdAt" = now() - interval '25 hours'`)
