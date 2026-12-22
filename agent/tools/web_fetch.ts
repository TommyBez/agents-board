import { defineTool } from 'eve/tools'
import { webFetch } from 'eve/tools/web_fetch'

export default defineTool({
  ...webFetch,
  label: { start: () => 'Legge una pagina web' },
})
