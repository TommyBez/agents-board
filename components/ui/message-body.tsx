import { memo } from 'react'
import type { ReactNode } from 'react'
import Markdown from 'react-markdown'
import type { Components, ExtraProps } from 'react-markdown'
import remarkGfm from 'remark-gfm'

const MATCH_CLASS = 'text-foreground rounded-sm bg-amber-200'
const MENTION_CLASS = 'bg-accent text-primary rounded px-0.5 font-medium'
const MENTION = /(?<mention>(?<![\w@.-])@[\w-]+(?:\.[\w-]+)*)/gu

interface Segment {
  text: string
  start: number
  matches: boolean
}

const segments = (text: string, match = '') => {
  if (!match) {
    return [{ text, start: 0, matches: false }]
  }
  const found: Segment[] = []
  const lower = text.toLocaleLowerCase('en-GB')
  const needle = match.toLocaleLowerCase('en-GB')
  let start = 0
  let index = lower.indexOf(needle)
  while (index >= 0) {
    const end = index + match.length
    found.push({ text: text.slice(start, index), start, matches: false }, { text: text.slice(index, end), start: index, matches: true })
    start = end
    index = lower.indexOf(needle, start)
  }
  return [...found, { text: text.slice(start), start, matches: false }]
}

export const highlighted = (text: string, match?: string): ReactNode =>
  segments(text, match).map((segment) =>
    segment.matches ? (
      <mark key={segment.start} className={MATCH_CLASS}>
        {segment.text}
      </mark>
    ) : (
      segment.text
    )
  )

type HtmlElement = NonNullable<ExtraProps['node']>
type HtmlContent = HtmlElement['children'][number]
interface HtmlParent {
  children: (HtmlContent | { type: 'doctype' })[]
}

const element = (tagName: string, className: string, children: HtmlContent[]): HtmlElement => ({
  type: 'element',
  tagName,
  properties: { className: [className] },
  children,
})

const markMatches = (value: string, match: string) =>
  segments(value, match).map(({ text, matches }): HtmlContent => {
    const node: HtmlContent = { type: 'text', value: text }
    return matches ? element('mark', MATCH_CLASS, [node]) : node
  })

const markMentions = (value: string, match: string) =>
  value.split(MENTION).flatMap((part, index) => {
    const marked = markMatches(part, match)
    return index % 2 ? [element('span', MENTION_CLASS, marked)] : marked
  })

const MENTION_TAGS = ['p', 'li']
const SEARCHED_MENTION_TAGS = [...MENTION_TAGS, 'strong', 'em']

const rehypeMarks = (match = '') => {
  const mentionTags = match ? SEARCHED_MENTION_TAGS : MENTION_TAGS
  const markerOf = (tagName: string) => {
    if (mentionTags.includes(tagName)) {
      return markMentions
    }
    return match && tagName === 'code' ? markMatches : null
  }
  const markWithin = (parent: HtmlParent) => {
    for (const child of parent.children) {
      if (child.type !== 'element') {
        continue
      }
      markWithin(child)
      const mark = markerOf(child.tagName)
      if (mark) {
        child.properties = {}
        child.children = child.children.flatMap((node) => (node.type === 'text' || node.type === 'raw' ? mark(node.value, match) : [node]))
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
        {alt === '' ? 'Open image' : alt}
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
}

const MessageText = ({ text, match }: { text: string; match?: string }) => (
  <div className="prose-chat">
    <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[[rehypeMarks, match]]} components={components}>
      {text}
    </Markdown>
  </div>
)

export const MessageBody = memo(MessageText)
