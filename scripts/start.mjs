import { createRequire } from 'node:module'

import { runNext } from './next.mjs'

const [command, ...args] = process.argv.slice(2)
const require = createRequire(import.meta.url)
const { loadEnvConfig } = createRequire(require.resolve('next/package.json'))('@next/env')
loadEnvConfig(process.cwd(), command === 'dev')
await runNext(command, args, process.env)
