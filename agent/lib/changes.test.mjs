import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'

import { BASE_BRANCH } from '../../lib/dev-agent/repository.ts'
import { readChange } from './changes.ts'

const execute = execFile[promisify.custom]
const text = (bytes) => bytes && Buffer.from(bytes).toString()

const localSandbox = async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 't-board-changes-'))
  t.after(async () => {
    await rm(root, { recursive: true, force: true })
  })
  const repository = path.join(root, 'repository')
  const local = (command) => command.replaceAll('/tmp/t-board-publish', path.join(root, 'scratch'))
  await execute('git', ['init', '-q', repository])
  return {
    repository,
    git: async (...args) =>
      await execute('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], { cwd: repository }),
    session: {
      run: async ({ command }) => {
        const { stdout, stderr } = await execute('sh', ['-c', local(command)], { cwd: repository })
        return { exitCode: 0, stdout, stderr }
      },
      readBinaryFile: async ({ path: file }) => await readFile(local(file)),
    },
  }
}

test('a change keeps the order of its files and pairs each with its own old and new content', async (t) => {
  const { repository, git, session } = await localSandbox(t)
  const write = async (name, content) => {
    await writeFile(path.join(repository, name), content)
  }
  await Promise.all([write('edited.txt', 'before'), write('mode.sh', 'same'), write('removed.txt', 'gone')])
  await git('add', '-A')
  await git('commit', '-qm', 'base')
  await git('update-ref', `refs/remotes/origin/${BASE_BRANCH}`, 'HEAD')
  await Promise.all([
    write('edited.txt', 'after'),
    chmod(path.join(repository, 'mode.sh'), 0o755),
    rm(path.join(repository, 'removed.txt')),
    ...['copy-1.txt', 'copy-2.txt', 'copy-3.txt'].map(async (name) => {
      await write(name, 'same')
    }),
  ])

  const { files } = await readChange(session)
  assert.deepEqual(
    files.map((file) => [file.path, text(file.oldContent), text(file.content)]),
    [
      ['copy-1.txt', null, 'same'],
      ['copy-2.txt', null, 'same'],
      ['copy-3.txt', null, 'same'],
      ['edited.txt', 'before', 'after'],
      ['mode.sh', 'same', 'same'],
      ['removed.txt', 'gone', null],
    ]
  )
})
