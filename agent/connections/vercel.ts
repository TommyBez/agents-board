import { connect } from '@vercel/connect/eve'
import { defineMcpClientConnection } from 'eve/connections'

import { VERCEL_CONNECTOR } from '../../lib/dev-agent/repository'

export default defineMcpClientConnection({
  url: 'https://mcp.vercel.com',
  description:
    'Vercel, read-only: deployments and build logs, production logs and errors, Dev runs, domains and T-Board statistics. Team and project IDs come from list_teams, then list_deployments.',
  auth: connect({ connector: VERCEL_CONNECTOR, principalType: 'app' }),
  tools: {
    allow: [
      'list_teams',
      'list_deployments',
      'get_deployment',
      'list_deployment_events',
      'get_runtime_logs',
      'get_runtime_errors',
      'list_agent_runs',
      'get_agent_run',
      'get_agent_run_trace',
      'list_project_domains',
      'count_pageviews',
      'aggregate_pageviews',
      'count_events',
      'aggregate_events',
    ],
  },
})
