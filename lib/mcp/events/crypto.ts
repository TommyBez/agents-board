import 'server-only'
import { createHmac } from 'node:crypto'
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto'

// Rotating BETTER_AUTH_SECRET makes every stored endpoint and queued job unreadable.
function encryptionKey(id: string) {
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret) throw new Error('Missing encryption key')
  return createHmac('sha256', secret).update('bacheca:mcp-webhook:v1:').update(id).digest('hex')
}

export function seal(id: string, data: string) {
  return symmetricEncrypt({ key: encryptionKey(id), data })
}

export function unseal(id: string, data: string) {
  return symmetricDecrypt({ key: encryptionKey(id), data })
}
