import { createPublication } from '../dev-agent/publications.ts'

const bytes = (text) => new TextEncoder().encode(text)

export const PUBLICATION_FILES = {
  added: 'lib/dates/relative.ts',
  modified: 'components/t-board/empty.tsx',
  deleted: 'lib/dates/legacy.ts',
}

export const seedPublication = async (db) =>
  await createPublication(db, {
    threadId: 'p1',
    base: 'a'.repeat(40),
    title: 'Mostra le date relative nei task',
    body: 'Sostituisce le date assolute con “ieri” e “domani”.\n\nVerifica: pnpm test',
    files: [
      {
        path: PUBLICATION_FILES.added,
        status: 'A',
        oldSha: null,
        mode: '100644',
        sha: 'b'.repeat(40),
        oldContent: null,
        content: bytes("export const relativeDay = (days: number) => ['oggi', 'domani'][days]\n"),
      },
      {
        path: PUBLICATION_FILES.modified,
        status: 'M',
        oldSha: 'c'.repeat(40),
        mode: '100644',
        sha: 'd'.repeat(40),
        oldContent: bytes('export const Empty = () => (\n  <p className="subtle">Nessun elemento</p>\n)\n'),
        content: bytes('export const Empty = () => (\n  <p className="subtle">Ancora niente da mostrare</p>\n)\n'),
      },
      {
        path: PUBLICATION_FILES.deleted,
        status: 'D',
        oldSha: 'e'.repeat(40),
        mode: null,
        sha: null,
        oldContent: bytes('export const legacyDate = (date: Date) => date.toString()\n'),
        content: null,
      },
    ],
  })
