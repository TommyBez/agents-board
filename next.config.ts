import { withEve } from 'eve/next'
import type { NextConfig } from 'next'

import { MAX_FILE_BYTES } from './lib/board/limits'

const nextConfig: NextConfig = {
  agentRules: true,
  devIndicators: false,
  cacheComponents: true,
  partialPrefetching: true,
  headers: () => [
    {
      source: '/api/mcp',
      headers: [
        { key: 'Access-Control-Allow-Origin', value: '*' },
        { key: 'Access-Control-Allow-Methods', value: 'GET, POST, DELETE, OPTIONS' },
        {
          key: 'Access-Control-Allow-Headers',
          value: 'Authorization, Content-Type, Accept, DPoP, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID',
        },
        { key: 'Access-Control-Expose-Headers', value: 'WWW-Authenticate, Mcp-Session-Id, Mcp-Protocol-Version' },
      ],
    },
    {
      source: '/.well-known/:document(oauth-authorization-server|oauth-protected-resource|openid-configuration)/:path*',
      headers: [
        { key: 'Access-Control-Allow-Origin', value: '*' },
        { key: 'Access-Control-Allow-Methods', value: 'GET, HEAD, OPTIONS' },
        { key: 'Access-Control-Allow-Headers', value: '*' },
        { key: 'Access-Control-Max-Age', value: '86400' },
      ],
    },
  ],
  experimental: {
    exposeTestingApiInProductionBuild: process.env.EXPOSE_TESTING_API === '1',
    serverActions: { bodySizeLimit: `${MAX_FILE_BYTES / 1024 / 1024 + 1}mb` },
  },
}

export default withEve(nextConfig)
