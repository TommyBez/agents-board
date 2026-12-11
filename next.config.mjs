import { withEve } from 'eve/next'

/** @type {import('next').NextConfig} */
const nextConfig = {
  // `next dev` would otherwise write an AGENTS.md at the repo root on every start.
  agentRules: false,
  images: {
    unoptimized: true,
  },
}

// The agent shares /eve/v1/* with Next in development and on Vercel.
export default withEve(nextConfig)
