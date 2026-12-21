export const endInviteCooldown = async (db, email) => {
  await db.$client.query(`UPDATE invite SET "createdAt" = timestamp '2000-01-01' WHERE email = $1`, [email])
}

export const expireInvite = async (db, email) => {
  await db.$client.query(`UPDATE invite SET "expiresAt" = timestamp '2000-01-01' WHERE email = $1`, [email])
}

export const ageInviteRequests = async (db) => {
  await db.$client.query(`UPDATE invite_request SET "createdAt" = now() - interval '61 minutes'`)
}

export const expireSignInCodes = async (db) => {
  await db.$client.query(`UPDATE verification SET "expiresAt" = now() - interval '1 minute'`)
}

export const expireSubscription = async (db, id) => {
  await db.$client.query('UPDATE mcp_event_subscription SET "expiresAt" = now() WHERE id = $1', [id])
}

export const ageCallbackProof = async (db, subscriptionId) => {
  await db.$client.query(`UPDATE mcp_event_subscription SET "activatedAt" = now() - interval '2 hours' WHERE id = $1`, [subscriptionId])
}

export const expireDeliveryCheck = async (db, clientId) => {
  await db.$client.query(`UPDATE space_connection SET "checkRequestedAt" = now() - interval '11 minutes' WHERE "clientId" = $1`, [clientId])
}

export const expireSpaceInvitation = async (db, id) => {
  await db.$client.query(`UPDATE invitation SET "expiresAt" = now() - interval '1 minute' WHERE id = $1`, [id])
}

export const expireDecision = async (db, id) => {
  await db.$client.query(`UPDATE space_decision SET "expiresAt" = now() - interval '10 seconds' WHERE id = $1`, [id])
}

export const makeRemindersDue = async (db) => {
  await db.$client.query(`UPDATE space_reminder SET "createdAt" = now() - interval '25 hours'`)
}
