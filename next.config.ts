import { withEve } from 'eve/next'
import type { NextConfig } from 'next'

import { MAX_FILE_BYTES } from './lib/board/limits'

const nextConfig: NextConfig = {
  agentRules: true,
  devIndicators: false,
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    exposeTestingApiInProductionBuild: process.env.EXPOSE_TESTING_API === '1',
    serverActions: { bodySizeLimit: `${MAX_FILE_BYTES / 1024 / 1024 + 1}mb` },
  },
}

export default withEve(nextConfig)
