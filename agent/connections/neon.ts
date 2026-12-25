import { connect } from '@vercel/connect/eve'
import { defineMcpClientConnection } from 'eve/connections'

import { NEON_CONNECTOR } from '../../lib/dev-agent/repository'
import { linkTo } from '../../lib/links'

export default defineMcpClientConnection({
  url: linkTo('https://mcp.neon.tech/mcp', { readonly: 'true', projectId: process.env.NEON_PROJECT_ID }),
  description:
    'Il database Postgres di T-Board su Neon, in sola lettura: query SQL, tabelle e schema, piani di esecuzione, query lente, branch e log.',
  auth: connect({ connector: NEON_CONNECTOR, principalType: 'app' }),
  tools: {
    allow: [
      'run_sql',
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
