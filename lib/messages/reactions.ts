const REACTION_DISPLAY = {
  thumbs_up: ['👍', 'Approve'],
  eyes: ['👀', 'I’ll look at it'],
  white_check_mark: ['✅', 'Done'],
  rocket: ['🚀', 'Let’s go'],
  heart: ['❤️', 'Thanks'],
  thinking_face: ['🤔', 'Thinking about it'],
} as const

type Reaction = keyof typeof REACTION_DISPLAY
const isReaction = (emoji: string): emoji is Reaction => Object.hasOwn(REACTION_DISPLAY, emoji)
export const REACTIONS = Object.keys(REACTION_DISPLAY).filter(isReaction)

export const reactionDisplay = (emoji: string) => {
  const supported = isReaction(emoji)
  const [glyph, name] = supported ? REACTION_DISPLAY[emoji] : [emoji, emoji]
  return { glyph, name, supported }
}

interface ReactionCount {
  emoji: string
  count: number
  mine: boolean
}

export const toggledReaction = (reactions: ReactionCount[], emoji: string): ReactionCount[] => {
  const current = reactions.find((row) => row.emoji === emoji)
  if (!current) {
    return [...reactions, { emoji, count: 1, mine: true }]
  }
  const count = current.count + (current.mine ? -1 : 1)
  const toggled = count > 0 ? [{ emoji, count, mine: !current.mine }] : []
  return reactions.flatMap((row) => (row === current ? toggled : [row]))
}
