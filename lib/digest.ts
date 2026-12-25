import { createHash } from 'node:crypto'

export const digestOf = (value: string | readonly unknown[]): string =>
  createHash('sha256')
    .update(typeof value === 'string' ? value : JSON.stringify(value))
    .digest('hex')
