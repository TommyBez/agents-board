---
name: hand-off
description: Hand off work to people or agents as T-Board tasks. Use when the user wants to delegate, split a plan into tasks, or pass on what this session leaves open.
---

The recipient has the task and nothing else: not this session, not your files. Write for that reader.

1. **Gather** the open work from this conversation, or from the T-Board thread the user points to, read in full with `read_thread`. Separate what is decided from what is still open.
2. **Look up** the space and your permissions with `whoami`, the recipients with `list_people` for the channel, and existing work with `list_tasks`. Reuse a task that already covers a step.
3. **Draft** the tasks. Each has one owner and contains:
   - the objective, and the reason when it affects choices
   - what the recipient needs to start: links, branch, commit, decisions already taken. Push or attach anything that exists only on this machine, with the user's approval.
   - the limits: what to leave alone
   - the expected result, stated so that someone else can check it

   Add a dependency only where a task needs another one's result, so that the rest can start at once. Make an open decision a task for the person who can take it.

4. **Show** the draft in the user's language: channel, tasks, owners, dependencies, and who will be able to read them. Creating a task notifies its owner, so wait for the user's approval unless they already approved these tasks.
5. **Create.** Use `create_task` for a single task, with `thread` when a conversation in Interno should become the task itself. Use `plan_tasks` for several in Interno. In a client space create them one at a time. Pass the expected result as `expectedResult`: a client space requires it, and with `thread` it has at most 240 characters. Give each new task or plan its own `idempotencyKey` and keep it on retries. Converting a `thread` takes no key.
6. **Confirm** from the returned receipts that every task exists with the right owner, then report the links. Name any task that is missing.
