import { defineTool } from 'eve/tools'
import { readFile } from 'eve/tools/read_file'

import { activityLabel } from '../lib/activity'

export default defineTool({
  ...readFile,
  label: { start: ({ filePath }) => activityLabel('Legge', filePath) },
})
