'use client'

import { Children, memo, type ReactNode } from 'react'
import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

export function highlighted(text: string, match?: string) {
  if (!match) return text
  const parts: ReactNode[] = []
  const lower = text.toLocaleLowerCase('it')
  const needle = match.toLocaleLowerCase('it')
  let start = 0
  let index = lower.indexOf(needle)
  while (index >= 0) {
    parts.push(text.slice(start, index))
    parts.push(
      <mark key={index} className="rounded-sm bg-amber-200 text-foreground">
        {text.slice(index, index + match.length)}
      </mark>,
    )
    start = index + match.length
    index = lower.indexOf(needle, start)
  }
  return parts.length ? [...parts, text.slice(start)] : text
}

function format(children: ReactNode, match?: string) {
  return Children.map(children, (child) =>
    typeof child !== 'string'
      ? child
      : child.split(/((?<![\w@.-])@[\w-]+(?:\.[\w-]+)*)/g).map((part, index) =>
          index % 2 ? (
            <span key={index} className="rounded bg-accent px-0.5 font-medium text-primary">
              {highlighted(part, match)}
            </span>
          ) : (
            highlighted(part, match)
          ),
        ),
  )
}

const markdown: Components = {
  a: ({ children, href }) => (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow">
      {children}
    </a>
  ),
  // Don't load third-party tracking pixels when rendering private work.
  img: ({ src, alt }) =>
    typeof src === 'string' && src ? (
      <a href={src} target="_blank" rel="noreferrer">
        {alt || 'Apri immagine'}
      </a>
    ) : (
      <span>{alt}</span>
    ),
  // Headings in user content should not replace the page heading.
  ...Object.fromEntries(
    ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((tag) => [
      tag,
      ({ children }: { children?: ReactNode }) => <p className="mt-2 mb-1 font-semibold text-foreground">{children}</p>,
    ]),
  ),
}

export const MessageBody = memo(function MessageBody({ text, match }: { text: string; match?: string }) {
  return (
    <div className="prose-chat">
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          ...markdown,
          p: ({ children }) => <p>{format(children, match)}</p>,
          li: ({ children }) => <li>{format(children, match)}</li>,
          ...(match && {
            strong: ({ children }) => <strong>{format(children, match)}</strong>,
            em: ({ children }) => <em>{format(children, match)}</em>,
            code: ({ children }) => <code>{typeof children === 'string' ? highlighted(children, match) : children}</code>,
          }),
        }}
      >
        {text}
      </Markdown>
    </div>
  )
})
