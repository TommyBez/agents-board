import type { NextConfig } from 'next'
import { withEve } from 'eve/next'
import { MAX_FILE_BYTES } from './lib/board/limits'

const nextConfig: NextConfig = {
  agentRules: false,
  devIndicators: false,
  experimental: { serverActions: { bodySizeLimit: `${MAX_FILE_BYTES / 1024 / 1024 + 1}mb` } },
  images: {
    unoptimized: true,
  },
}

export default withEve(nextConfig)
