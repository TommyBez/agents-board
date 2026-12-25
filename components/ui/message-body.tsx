import { memo } from 'react'
import type { ReactNode } from 'react'
import Markdown from 'react-markdown'
import type { Components, ExtraProps } from 'react-markdown'
import remarkGfm from 'remark-gfm'

const MENTION = /(?<mention>(?<![\w@.-])@[\w-]+(?:\.[\w-]+)*)/gu

const splitMatches = (text: string, match: string) => {
  const lower = text.toLocaleLowerCase('it')
  const needle = match.toLocaleLowerCase('it')
  const parts: string[] = []
  let start = 0
  let index = match ? lower.indexOf(needle) : -1
  while (index >= 0) {
    const end = index + match.length
    parts.push(text.slice(start, index), text.slice(index, end))
    start = end
    index = lower.indexOf(needle, start)
  }
  return [...parts, text.slice(start)]
}

const Match = ({ children }: { children?: ReactNode }) => <mark className="text-foreground rounded-sm bg-amber-200">{children}</mark>

export const highlighted = (text: string, match: string) =>
  splitMatches(text, match).map((part, index) => (index % 2 ? <Match key={index}>{part}</Match> : part))

type HtmlContent = NonNullable<ExtraProps['node']>['children'][number]
interface HtmlParent {
  children: (HtmlContent | { type: 'doctype' })[]
}

const textNode = (value: string): HtmlContent => ({ type: 'text', value })
const element = (tagName: string, children: HtmlContent[]): HtmlContent => ({ type: 'element', tagName, properties: {}, children })

const markMatches = (value: string, match: string) =>
  splitMatches(value, match).map((part, index) => (index % 2 ? element('mark', [textNode(part)]) : textNode(part)))

const markMentions = (value: string, match: string) =>
  value.split(MENTION).flatMap((part, index) => {
    const marked = markMatches(part, match)
    return index % 2 ? [element('span', marked)] : marked
  })

const rehypeMarks = (match: string) => {
  const mentionTags = match ? ['p', 'li', 'strong', 'em'] : ['p', 'li']
  const markWithin = (parent: HtmlParent) => {
    for (const child of parent.children) {
      if (child.type === 'element') {
        markWithin(child)
        const mentions = mentionTags.includes(child.tagName)
        if (mentions || (match && child.tagName === 'code')) {
          const mark = mentions ? markMentions : markMatches
          child.properties = {}
          child.children = child.children.flatMap((node) =>
            node.type === 'text' || node.type === 'raw' ? mark(node.value, match) : [node]
          )
        }
      }
    }
  }
  return markWithin
}

const Heading = ({ children }: { children?: ReactNode }) => <p className="text-foreground mt-2 mb-1 font-semibold">{children}</p>

const components: Components = {
  a: ({ children, href }) => (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow">
      {children}
    </a>
  ),
  img: ({ src, alt = '' }) =>
    typeof src === 'string' && src ? (
      <a href={src} target="_blank" rel="noreferrer">
        {alt === '' ? 'Apri immagine' : alt}
      </a>
    ) : (
      <span>{alt}</span>
    ),
  h1: Heading,
  h2: Heading,
  h3: Heading,
  h4: Heading,
  h5: Heading,
  h6: Heading,
  mark: Match,
  span: ({ children }) => <span className="bg-accent text-primary rounded px-0.5 font-medium">{children}</span>,
}

const MessageText = ({ text, match = '' }: { text: string; match?: string }) => (
  <div className="prose-chat">
    <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[[rehypeMarks, match]]} components={components}>
      {text}
    </Markdown>
  </div>
)

export const MessageBody = memo(MessageText)
