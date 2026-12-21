import { Children, memo } from 'react'
import type { ReactNode } from 'react'
import Markdown from 'react-markdown'
import type { Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

export const highlighted = (text: string, match?: string) => {
  if (!match) {
    return text
  }
  const parts: ReactNode[] = []
  const lower = text.toLocaleLowerCase('it')
  const needle = match.toLocaleLowerCase('it')
  let start = 0
  let index = lower.indexOf(needle)
  while (index >= 0) {
    parts.push(
      text.slice(start, index),
      <mark key={index} className="text-foreground rounded-sm bg-amber-200">
        {text.slice(index, index + match.length)}
      </mark>
    )
    start = index + match.length
    index = lower.indexOf(needle, start)
  }
  return parts.length ? [...parts, text.slice(start)] : text
}

const format = (children: ReactNode, match?: string) =>
  Children.map(children, (child) =>
    typeof child === 'string'
      ? child.split(/((?<![\w@.-])@[\w-]+(?:\.[\w-]+)*)/gu).map((part, index) =>
          index % 2 ? (
            <span key={index} className="bg-accent text-primary rounded px-0.5 font-medium">
              {highlighted(part, match)}
            </span>
          ) : (
            highlighted(part, match)
          )
        )
      : child
  )

const markdown: Components = {
  a: ({ children, href }) => (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow">
      {children}
    </a>
  ),
  img: ({ src, alt }) =>
    typeof src === 'string' && src ? (
      <a href={src} target="_blank" rel="noreferrer">
        {alt || 'Apri immagine'}
      </a>
    ) : (
      <span>{alt}</span>
    ),
  ...Object.fromEntries(
    ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((tag) => [
      tag,
      ({ children }: { children?: ReactNode }) => <p className="text-foreground mt-2 mb-1 font-semibold">{children}</p>,
    ])
  ),
}

const MessageText = ({ text, match }: { text: string; match?: string }) => (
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

export const MessageBody = memo(MessageText)
