import { defineWorkflowTool } from 'eve/tools'
import { sleep } from 'eve/tools/sleep'
import { z } from 'zod'

import { LEASE_CHECK_MS } from '../../lib/dev-agent/timing'

export default defineWorkflowTool({
  ...sleep,
  description:
    'Aspetta prima di ricontrollare qualcosa che richiede tempo, come i controlli di una pull request o un deploy. Per attese più lunghe, ripeti.',
  label: { start: () => 'Aspetta' },
  inputSchema: z.object({
    seconds: z
      .number()
      .int()
      .min(1)
      .max(LEASE_CHECK_MS / 1000),
  }),
})
