import { connect } from '@vercel/connect/eve'
import { defineMcpClientConnection } from 'eve/connections'

import { VERCEL_CONNECTOR } from '../../lib/dev-agent/repository'

export default defineMcpClientConnection({
  url: 'https://mcp.vercel.com',
  description:
    'Vercel in sola lettura: deploy e log di build, log ed errori di produzione, esecuzioni di Dev, domini e statistiche di T-Board. Gli ID del team e del progetto si trovano con list_teams e poi list_deployments.',
  auth: connect({ connector: VERCEL_CONNECTOR, principalType: 'app' }),
  tools: {
    allow: [
      'list_teams',
      'list_deployments',
      'get_deployment',
      'get_deployment_build_logs',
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
