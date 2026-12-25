import { createHash, createHmac } from 'node:crypto'

export const digestOf = (value: string | readonly unknown[]): string =>
  createHash('sha256')
    .update(typeof value === 'string' ? value : JSON.stringify(value))
    .digest('hex')

export const keyedDigest = (text: string) => {
  const secret = process.env.BETTER_AUTH_SECRET ?? ''
  if (!secret) {
    throw new Error('Missing BETTER_AUTH_SECRET')
  }
  return createHmac('sha256', secret).update(text)
}
