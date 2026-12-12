import 'server-only'
import { z } from 'zod'
import type { Attachment } from '@vercel/board'
import { FILE_NAME_PATTERN, MAX_FILE_BYTES, MAX_FILE_NAME, MAX_FILES } from '@/lib/board/limits'
import { findMessage } from '@/lib/board/threads'
import type { Caller } from './context'
import { ToolError, notFound } from './errors'

// Files travel inline in a tool call or result. A Vercel function request or response is at most
// 4.5 MB, and base64 grows bytes by a third: MAX_FILE_BYTES of uploads per call fits, and
// MAX_DOWNLOAD_BYTES of download is 2.8 MB of base64. Text that escapes into more than
// MAX_RESPONSE_BYTES is refused.
export const MAX_DOWNLOAD_BYTES = 2 * 1024 * 1024
const MAX_RESPONSE_BYTES = 4_000_000

export const formatMB = (bytes: number) => `${Math.round((bytes / 1024 / 1024) * 10) / 10} MB`

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/

export const attachmentsField = z
  .array(
    z
      .object({
        name: z
          .string()
          .trim()
          .min(1)
          .max(MAX_FILE_NAME)
          .regex(FILE_NAME_PATTERN, 'A file name, without slashes.')
          .describe('File name with its extension, e.g. "report.md" or "screenshot.png".'),
        type: z
          .string()
          .regex(/^[\w.+-]+\/[\w.+-]+$/, 'A MIME type like "text/markdown".')
          .optional()
          .describe('MIME type. Without it, the board takes it from the extension.'),
        text: z.string().optional().describe('The content, for a text file (UTF-8).'),
        base64: z.string().optional().describe('The content, base64-encoded, for a binary file.'),
      })
      .refine((file) => (file.text === undefined) !== (file.base64 === undefined), 'Give the content as exactly one of `text` or `base64`.'),
  )
  .max(MAX_FILES)
  .optional()
  .describe(`Files to attach, sent inline: up to ${MAX_FILES}, ${formatMB(MAX_FILE_BYTES)} in all.`)

type AttachmentInput = NonNullable<z.infer<typeof attachmentsField>>

/**
 * Stores the files on the board, as this identity, for the write that carries them. Only files sent in
 * the call itself are attached, never an attachment id: an id could name a file of a channel the person
 * can't read, and the board would copy it into this one.
 */
export async function uploadAttachments(caller: Caller, files: AttachmentInput | undefined): Promise<Attachment[] | undefined> {
  if (!files || files.length === 0) return undefined
  const decoded = files.map((file) => {
    if (file.base64 !== undefined) {
      const compact = file.base64.replace(/\s+/g, '')
      if (!BASE64.test(compact) || compact.length % 4 === 1) throw new ToolError('invalid_attachment', `"${file.name}": base64 is not valid.`)
      return { file, data: new Uint8Array(Buffer.from(compact, 'base64')) }
    }
    return { file, data: new TextEncoder().encode(file.text ?? '') }
  })
  const total = decoded.reduce((sum, { data }) => sum + data.byteLength, 0)
  if (total > MAX_FILE_BYTES) throw new ToolError('attachment_too_large', `Files are ${formatMB(total)} in all; at most ${formatMB(MAX_FILE_BYTES)} per call.`)
  if (decoded.some(({ data }) => data.byteLength === 0)) throw new ToolError('invalid_attachment', 'An attached file is empty.')
  return Promise.all(
    decoded.map(({ file, data }) =>
      caller.board.upload({ data: data as Uint8Array<ArrayBuffer>, name: file.name, ...(file.type ? { type: file.type } : file.text !== undefined && !/\.\w+$/.test(file.name) ? { type: 'text/plain' } : {}) }),
    ),
  )
}

const TEXT_TYPE = /^(text\/|application\/(json|xml|yaml|x-yaml|javascript|typescript|x-sh|sql|toml|csv|x-ndjson)\b)|\+(json|xml)\b/

export async function readAttachment(caller: Caller, messageId: string, attachmentId: string) {
  const message = await findMessage(caller.board, await caller.rootOf(messageId), messageId)
  const attachment = message?.attachments.find((file) => file.id === attachmentId)
  if (!message || message.deleted || !attachment) throw notFound(`Attachment "${attachmentId}" of message "${messageId}"`)
  if (attachment.size > MAX_DOWNLOAD_BYTES) {
    throw new ToolError('attachment_too_large', `"${attachment.name}" is ${formatMB(attachment.size)}; read_attachment returns files up to ${formatMB(MAX_DOWNLOAD_BYTES)}.`)
  }
  const response = await caller.board.download(attachment.id)
  if (!response.ok) throw new ToolError('download_failed', `The board answered ${response.status} for "${attachment.name}".`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.byteLength > MAX_DOWNLOAD_BYTES) throw new ToolError('attachment_too_large', `"${attachment.name}" is larger than ${formatMB(MAX_DOWNLOAD_BYTES)}.`)
  const type = response.headers.get('content-type') ?? attachment.type
  const base = { id: attachment.id, name: attachment.name, type, size: bytes.byteLength }
  const text = TEXT_TYPE.test(type) ? utf8(bytes) : null
  const file = text !== null ? { ...base, encoding: 'utf8' as const, text } : { ...base, encoding: 'base64' as const, base64: Buffer.from(bytes).toString('base64') }
  // The tool returns it once, as JSON text inside the JSON-RPC response: both encodings count.
  if (Buffer.byteLength(JSON.stringify(JSON.stringify(file))) > MAX_RESPONSE_BYTES) {
    throw new ToolError('attachment_too_large', `"${attachment.name}" is too large to return once encoded (at most ${formatMB(MAX_RESPONSE_BYTES)}).`)
  }
  return file
}

function utf8(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}
