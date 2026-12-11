import { defineTool } from 'eve/tools'
import { z } from 'zod'
import { readChange } from '../lib/changes'
import { describeFiles } from '../lib/publish-policy'
import { requireAdminThread } from '../lib/tool-guard'

export default defineTool({
  description: [
    'Prepara la pubblicazione delle modifiche fatte in repo/ (rispetto a origin/main): le legge dalla sandbox,',
    'le controlla e restituisce base, digest e file. Passa digest e file, identici, a publish_pull_request.',
  ].join(' '),
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    await requireAdminThread(ctx.session.auth.current)
    const change = await readChange(await ctx.getSandbox())
    return { base: change.base, digest: change.digest, files: describeFiles(change.files) }
  },
})
