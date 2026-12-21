import { randomBytes } from 'node:crypto'

import { Client } from 'pg'

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

export const isLoopback = (host) => LOOPBACK.has(host)

export const isLocalDatabase = (url) => {
  const { host } = new Client({ connectionString: url })
  return isLoopback(host) || host.startsWith('/')
}

const REAL_SERVICES = [
  'BOARD_URL',
  'BOARD_TOKEN',
  'BOARD_PROFILE',
  'BOARD_EVENTS_RATE_LIMIT_ID',
  'VERIFICATION_IP_RATE_LIMIT_ID',
  'VERIFICATION_EMAIL_RATE_LIMIT_ID',
  'INVITE_REQUEST_RATE_LIMIT_ID',
  'ADMIN_ACCESS_RATE_LIMIT_ID',
  'VERCEL',
  'VERCEL_URL',
  'VERCEL_PROJECT_PRODUCTION_URL',
  'VERCEL_TOKEN',
  'VERCEL_OIDC_TOKEN',
  'VERCEL_QUEUE_BASE_URL',
  'VERCEL_QUEUE_TOKEN',
  'VERCEL_CLI_VERSION',
  'RESEND_API_KEY',
]

export const localEnvironment = ({ origin, mail }) => ({
  ...Object.fromEntries(REAL_SERVICES.map((name) => [name, ''])),
  BETTER_AUTH_URL: origin,
  MCP_RESOURCE_URL: `${origin}/api/mcp`,
  EMAIL_FROM: 'T-Board <no-reply@example.test>',
  ...mail,
})

const leaveDeployment = () => {
  delete process.env.VERCEL_ENV
  delete process.env.VERCEL_TARGET_ENV
  delete process.env.VERCEL_GIT_COMMIT_REF
  delete process.env.VERCEL_DEPLOYMENT_ID
  delete process.env.VERCEL_PROJECT_ID
  delete process.env.VERCEL_ORG_ID
}

export const isolateProcess = ({ origin = 'http://localhost:3000' } = {}) => {
  leaveDeployment()
  Object.assign(process.env, localEnvironment({ origin }), {
    NODE_ENV: 'test',
    BOARD_NAME: 'test',
    BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
    ADMIN_EMAIL: 'admin@example.test',
  })
}

const LOCAL_QUEUE_BROKER = {
  NODE_ENV: 'development',
  VERCEL_CLI_VERSION: '69.0.0',
  VERCEL_QUEUE_BASE_URL: 'http://127.0.0.1:3592',
  VERCEL_QUEUE_TOKEN: 'local-test',
}

export const withLocalQueueBroker = (t) => {
  const previous = Object.fromEntries(Object.keys(LOCAL_QUEUE_BROKER).map((name) => [name, process.env[name]]))
  Object.assign(process.env, LOCAL_QUEUE_BROKER)
  t.after(() => Object.assign(process.env, previous))
}
