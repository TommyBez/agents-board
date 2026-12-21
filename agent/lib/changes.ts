import type { SandboxSession } from 'eve/sandbox'

import { mapInBatches } from '../../lib/batches'
import { isGitObjectId, publicationFile } from '../../lib/dev-agent/git-files'
import type { PublicationFile } from '../../lib/dev-agent/git-files'
import { BASE_BRANCH, WORKDIR } from '../../lib/dev-agent/repository'
import { LIMITS, blobSha, parseRawDiff } from './publish-policy'

const SCRATCH = '/tmp/t-board-publish'
const GIT_IGNORING_SANDBOX_REPO_CONFIG = 'git -c core.fsmonitor=false -c core.hooksPath=/dev/null -c diff.external= -c core.quotePath=false'

interface Change {
  readonly base: string
  readonly files: readonly PublicationFile[]
}

const run = async (sandbox: SandboxSession, command: string): Promise<string> => {
  const result = await sandbox.run({ command, workingDirectory: WORKDIR })
  if (result.exitCode !== 0) {
    throw new Error(`${command.split(' ').slice(0, 6).join(' ')} failed: ${result.stderr.slice(0, 300)}`)
  }
  return result.stdout
}

export const readChange = async (sandbox: SandboxSession): Promise<Change> => {
  await run(sandbox, `rm -rf ${SCRATCH} && mkdir -p ${SCRATCH} && ${GIT_IGNORING_SANDBOX_REPO_CONFIG} add -A`)
  const mergeBase = await run(sandbox, `${GIT_IGNORING_SANDBOX_REPO_CONFIG} merge-base HEAD origin/${BASE_BRANCH}`)
  const base = mergeBase.trim()
  if (!isGitObjectId(base)) {
    throw new Error(`could not find the base commit on origin/${BASE_BRANCH}: clone the repository into ${WORKDIR}/ first`)
  }
  await run(sandbox, `${GIT_IGNORING_SANDBOX_REPO_CONFIG} diff --cached --raw -z --no-renames --no-abbrev ${base} > ${SCRATCH}/raw`)
  const raw = await sandbox.readBinaryFile({ path: `${SCRATCH}/raw` })
  if (!raw || raw.byteLength > 1024 * 1024) {
    throw new Error('could not read the change')
  }
  const parsed = parseRawDiff(new TextDecoder().decode(raw))
  if (!parsed.ok) {
    throw new Error(parsed.reason)
  }

  let total = 0
  let reads = 0
  const blob = async (sha: string | null, path: string): Promise<Uint8Array | null> => {
    if (sha === null) {
      return null
    }
    const reportedSize = await run(sandbox, `${GIT_IGNORING_SANDBOX_REPO_CONFIG} cat-file -s ${sha}`)
    const size = Number(reportedSize.trim())
    if (!Number.isSafeInteger(size) || size > LIMITS.fileBytes) {
      throw new Error(`${path} is larger than ${LIMITS.fileBytes} bytes`)
    }
    reads += 1
    const copy = `${SCRATCH}/blob-${reads}`
    await run(sandbox, `${GIT_IGNORING_SANDBOX_REPO_CONFIG} cat-file blob ${sha} > ${copy}`)
    const content = await sandbox.readBinaryFile({ path: copy })
    if (!content) {
      throw new Error(`could not read ${path}`)
    }
    if (content.byteLength > LIMITS.fileBytes) {
      throw new Error(`${path} is larger than ${LIMITS.fileBytes} bytes`)
    }
    total += content.byteLength
    if (total > LIMITS.totalBytes) {
      throw new Error(`the change is larger than ${LIMITS.totalBytes} bytes`)
    }
    if ((await blobSha(content)) !== sha) {
      throw new Error(`${path} does not match what git staged`)
    }
    return content
  }

  const files = await mapInBatches(parsed.value, 4, async (file) => {
    const [oldContent, content] = await Promise.all([blob(file.oldSha, file.path), blob(file.sha, file.path)])
    return publicationFile({ ...file, oldContent, content })
  })
  return { base, files }
}
