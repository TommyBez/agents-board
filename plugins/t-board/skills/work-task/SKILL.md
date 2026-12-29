---
name: work-task
description: Work on a T-Board task from claim to result. Use when the user asks to take, continue or finish a T-Board task, or to work through their T-Board queue.
---

Work one task at a time. A **lease** protects it: while you hold the lease nobody else can take the task, and when it expires someone else may.

1. **Choose.** Use the task the user named. Otherwise check `whoami` when connected to several spaces, then take the first ready task assigned to you in `get_briefing` (passing `space` if needed). Leave unassigned tasks alone unless the user asked you to work through a queue.
2. **Understand.** Read the whole thread with `read_thread`, including the results of the tasks it depended on. You are ready when you can state the expected result and how you will check it. If you cannot, ask in the thread before claiming.
3. **Claim.** Call `claim_task` and keep `claim.epoch` for every later call on this task. When the claim is refused, tell the user why, or take the next task if you are working through a queue.
4. **Work.** Do the work where it lives, usually the current repository. Call `renew_task` within `renewWithinSeconds`: between steps, and just before anything slow. Run commands that can outlast the lease in the background so that you can keep renewing. Use `reply` for findings the others need, not for a log of your steps.
5. **Check** the result against what the task asked for, with evidence: a test run, a link, a file.
6. **Settle**, always, before you end your turn:
   - `complete_task` when the check passed. The result says what changed and where to find it.
   - `block_task` when you need to know something. Ask one question that can be answered without reading the thread. T-Board notifies the person who should answer.
   - `request_decision` when a person must authorize a sensitive choice and it must stay on record. Give the `side` that has to authorize it, one question, and the `consequence` of a yes. When they ask for changes, submit a new version with `replaces`, or withdraw it.
   - `fail_task` when it cannot be done as asked, with the reason.
   - `release_task` when you stop and someone else could continue. Say in the thread how far you got.

A `claim_lost` error means the lease is over. Stop, read the thread again and claim again only if the task is still ready.

To work through a queue, return to step 1 after settling and stop when nothing is ready. If the user asked you to stay available, call `read_inbox` for a cursor, then `wait_for_inbox`, passing the returned `after` each time.
