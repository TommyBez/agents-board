import { withEve } from 'eve/next'

/** @type {import('next').NextConfig} */
const nextConfig = {
  typescript: {
    ignoreBuildErrors: false,
  },
  // `next dev` would otherwise write an AGENTS.md at the repo root on every start.
  agentRules: false,
  images: {
    unoptimized: true,
  },
}

// The developer agent in agent/ runs as its own service under /eve/v1/*: `next dev` starts it,
// `next build` builds it, and on Vercel it deploys with the app as one project.
export default withEve(nextConfig)
