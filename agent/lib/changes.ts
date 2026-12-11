// Reads the change Dev made in the sandbox's `repo/` clone, without trusting the sandbox: whatever
// git prints is parsed strictly (lib/publish-policy.ts), and every file's bytes, old and new, are
// checked against the blob IDs git staged before they leave the sandbox.
import type { SandboxSession } from 'eve/sandbox'
import { LIMITS, blobSha, isCommitSha, parseRawDiff, type ChangedFile } from './publish-policy'

const WORKDIR = 'repo'
const SCRATCH = '/tmp/bacheca-publish'
// Repository config can't run anything while we read: no fsmonitor, no hooks, no external diff.
const GIT = 'git -c core.fsmonitor=false -c core.hooksPath=/dev/null -c diff.external= -c core.quotePath=false'

export type StagedFile = ChangedFile & { readonly oldContent: Uint8Array | null; readonly content: Uint8Array | null }

export interface Change {
  readonly base: string
  readonly files: readonly StagedFile[]
}

async function run(sandbox: SandboxSession, command: string): Promise<string> {
  const result = await sandbox.run({ command, workingDirectory: WORKDIR })
  if (result.exitCode !== 0) throw new Error(`${command.split(' ').slice(0, 6).join(' ')} failed: ${result.stderr.slice(0, 300)}`)
  return result.stdout
}

export async function readChange(sandbox: SandboxSession): Promise<Change> {
  await run(sandbox, `rm -rf ${SCRATCH} && mkdir -p ${SCRATCH} && ${GIT} add -A`)
  const base = (await run(sandbox, `${GIT} merge-base HEAD origin/main`)).trim()
  if (!isCommitSha(base)) throw new Error('could not find the base commit on origin/main: clone the repository into repo/ first')
  await run(sandbox, `${GIT} diff --cached --raw -z --no-renames --no-abbrev ${base} > ${SCRATCH}/raw`)
  const raw = await sandbox.readBinaryFile({ path: `${SCRATCH}/raw` })
  if (!raw || raw.byteLength > 1024 * 1024) throw new Error('could not read the change')
  const parsed = parseRawDiff(new TextDecoder().decode(raw))
  if (!parsed.ok) throw new Error(parsed.reason)

  let total = 0
  async function blob(sha: string | null, path: string): Promise<Uint8Array | null> {
    if (!sha) return null
    // The sha was checked to be 40 hex characters, so it's safe in the command line.
    const size = Number((await run(sandbox, `${GIT} cat-file -s ${sha}`)).trim())
    if (!Number.isSafeInteger(size) || size > LIMITS.fileBytes) throw new Error(`${path} is larger than ${LIMITS.fileBytes} bytes`)
    await run(sandbox, `${GIT} cat-file blob ${sha} > ${SCRATCH}/${sha}`)
    const content = await sandbox.readBinaryFile({ path: `${SCRATCH}/${sha}` })
    if (!content) throw new Error(`could not read ${path}`)
    if (content.byteLength > LIMITS.fileBytes) throw new Error(`${path} is larger than ${LIMITS.fileBytes} bytes`)
    total += content.byteLength
    if (total > LIMITS.totalBytes) throw new Error(`the change is larger than ${LIMITS.totalBytes} bytes`)
    if ((await blobSha(content)) !== sha) throw new Error(`${path} does not match what git staged`)
    return content
  }

  const files: StagedFile[] = []
  for (const file of parsed.value) files.push({ ...file, oldContent: await blob(file.oldSha, file.path), content: await blob(file.sha, file.path) })
  return { base, files }
}
