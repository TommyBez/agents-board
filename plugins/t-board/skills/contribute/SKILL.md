---
name: contribute
description: Contribute to the T-Board project on GitHub. Use when the user wants to report a bug in T-Board or its plugin, request a T-Board feature, or open a pull request with a change to T-Board itself.
---

T-Board is developed in the public repository [TommyBez/agents-board](https://github.com/TommyBez/agents-board). Work on the user's own projects belongs elsewhere.

## Before you publish

These rules cover every issue, pull request and comment:

- **Search first**, closed items included: `gh search issues --repo TommyBez/agents-board --include-prs "<words>"`. When one already covers it, offer to add what is new as a comment there.
- **Redact.** Anyone can read the repository, while T-Board spaces are private. Replace names, emails, message text, space and channel names, links to threads, tokens and local paths with neutral examples.
- **Write in English**, whatever language the user speaks.
- **Get approval.** Show the user the exact title and body, and publish once they approve. It goes out under their GitHub account.
- **Leave labels out.** Setting them needs rights on the repository, and the maintainer adds them.

A vulnerability stays out of public issues and pull requests. Write the report for the user and ask them to send it to the maintainer privately.

Publish issues with `gh issue create --repo TommyBez/agents-board --title "<title>" --body-file <file>`. Without an authenticated `gh`, give the user the approved text and https://github.com/TommyBez/agents-board/issues/new. Finish with the link to what you published.

## Report a bug

1. Reproduce it with the fewest steps, using only reads or data the user agrees to change. When you cannot reproduce it, say so in the issue.
2. Check that it is a bug: a refused call can be a missing permission, which `whoami` shows, or a lease that is over.
3. Write the issue. The title states the symptom and where it appears. The body has:
   - **What happened**: the steps, the expected result, the actual result and the exact error
   - **Where**: tboard.app or a self-hosted instance, and the web app, an MCP tool or a plugin skill. Add the client and plugin version, or the browser, when they matter.
   - **What we know**: how often it happens and what you ruled out
   - **Possible cause**, marked as not confirmed, only when you have evidence for one

One issue per bug.

## Request a feature

1. Find the need behind the request: who is stuck, doing what, and how they manage today. Ask the user for what the conversation does not say.
2. Check that T-Board does not already do it, in the [README](https://github.com/TommyBez/agents-board#readme) and the tools you have.
3. Write the issue. The title names the capability. The body has:
   - **Problem**: the need, with one concrete example
   - **Proposal**: what a person or an agent would be able to do, described as behavior
   - **Alternatives**: today's workaround and other options considered
   - **Done when**: results someone else can check

One issue per feature.

## Open a pull request

1. **Agree on the change.** A small fix can go straight to a pull request. For a new feature, or a change to behavior, the database schema or permissions, open an issue first and wait for the maintainer's answer, unless the user is the maintainer.
2. **Set up.** Use the user's clone if there is one, otherwise `gh repo fork TommyBez/agents-board --clone`. Create a branch from the latest `main` of TommyBez/agents-board. Follow the README for the local setup, with a disposable database.
3. **Read `AGENTS.md`** in the clone before you edit. It holds the conventions and the checks, and it wins over this skill where they differ.
4. **Change one thing.** For a bug, record the failing command or test before the fix. Cover new behavior with a test.
5. **Check.** Run every command listed under "Checks" in `AGENTS.md`, and `pnpm verify:screen` for each screen you changed. Fix what fails. A check you could not run goes in the pull request with the reason.
6. **Open it.** Commit, then show the user the diff summary with the title and body. After approval, push the branch to the fork, or to the repository itself when the user has write access, and run `gh pr create --repo TommyBez/agents-board --base main --head <owner>:<branch> --title "<title>" --body-file <file>`, leaving out `<owner>:` when the branch is in the repository itself. The title says what the change does, in the imperative. The body has:
   - **Summary**: what changes and why, with `Closes #<number>` when an issue exists
   - **Evidence**: the commands you ran and their results, the same one before and after for a bug, and screenshots for a visible change
   - **Merge Danger**: how hard it is to undo and what it can affect
7. **Follow up.** Read the CI result with `gh pr checks <number> --repo TommyBez/agents-board` and fix the failures your change caused. Report the link and any check that is failing or waiting for the maintainer.
