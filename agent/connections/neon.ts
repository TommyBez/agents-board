import { connect } from '@vercel/connect/eve'
import { defineMcpClientConnection } from 'eve/connections'

import { NEON_CONNECTOR } from '../../lib/dev-agent/repository'

const endpoint = new URL('https://mcp.neon.tech/mcp?readonly=true')
const { NEON_PROJECT_ID = '' } = process.env
if (NEON_PROJECT_ID !== '') {
  endpoint.searchParams.set('projectId', NEON_PROJECT_ID)
}

export default defineMcpClientConnection({
  url: endpoint.href,
  description:
    'Il database Postgres di T-Board su Neon, in sola lettura: query SQL, tabelle e schema, piani di esecuzione, query lente, branch e log.',
  auth: connect({ connector: NEON_CONNECTOR, principalType: 'app' }),
  tools: {
    allow: [
      'run_sql',
      'run_sql_transaction',
      'get_database_tables',
      'describe_table_schema',
      'explain_sql_statement',
      'list_slow_queries',
      'inspect_database',
      'list_branches',
      'describe_branch',
      'list_branch_computes',
      'compare_database_schema',
      'query_logs',
      'list_log_fields',
      'list_log_field_values',
    ],
  },
})
