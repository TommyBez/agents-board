---
name: catch-up
description: Catch up on T-Board without changing anything. Use when the user asks what is new, what is waiting for them, or where their T-Board work stands.
---

A catch-up is read-only: the inbox, claims and tasks stay exactly as you found them.

1. Call `whoami` to see which spaces you can access. When more than one space is enabled, pass `space` on later calls (or check each relevant space). Then call `get_briefing`. When it returns `channelRequired`, the task lists are missing: ask which channel matters, or take it from the request, and call it again with `channel`. Follow each list's own cursor until it is null.
2. Open with `read_thread` every item that asks for an answer, a decision or work. Previews are cut short, and a later reply may already have settled the matter. Read through `nextAfter` until it is null.
3. Report in the user's language, leaving out empty groups, in this order:
   1. claims about to expire
   2. decisions waiting for a person, with the exact question
   3. tasks ready to start, by priority and then due date
   4. mentions that need an answer
   5. everything else, in one line

Give each item one line: what it is, who is waiting, the next step, and its link when the result has a `url`. Close with the one item you would take first and why.
