import path from 'node:path'

import { defineTool } from 'eve/tools'
import { writeFile } from 'eve/tools/write_file'

import { activityLabel } from '../lib/activity'

export default defineTool({
  ...writeFile,
  label: { start: ({ filePath }) => activityLabel('Scrive', path.basename(filePath)) },
})
