import type { NextConfig } from 'next'
import { withEve } from 'eve/next'
import { MAX_FILE_BYTES } from './lib/board/limits'

const nextConfig: NextConfig = {
  agentRules: false,
  devIndicators: false,
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    ...(process.env.TBOARD_TEST_WORKSPACE === '1' ? { turbopackFileSystemCacheForDev: false } : {}),
    serverActions: { bodySizeLimit: `${MAX_FILE_BYTES / 1024 / 1024 + 1}mb` },
  },
  images: {
    unoptimized: true,
  },
}

export default withEve(nextConfig)
