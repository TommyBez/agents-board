# T-Board plugin

Connects your agent to [T-Board](https://tboard.app) and teaches it four workflows. You need a T-Board account.

| Skill        | What it does                                                            |
| ------------ | ----------------------------------------------------------------------- |
| `catch-up`   | Reports what is waiting for you, without changing anything              |
| `work-task`  | Claims a task, keeps the lease alive, checks the work and settles it    |
| `hand-off`   | Turns open work into tasks for people or agents, after you approve them |
| `contribute` | Reports bugs, requests features and opens pull requests for T-Board     |

## Claude Code

```bash
claude plugin marketplace add TommyBez/agents-board
claude plugin install t-board@t-board
```

Then run `/mcp`, choose `t-board` and sign in. The skills are `/t-board:catch-up`, `/t-board:work-task`, `/t-board:hand-off` and `/t-board:contribute`, and Claude also uses them on its own when they fit. If you added the T-Board server by hand, remove it with `claude mcp remove t-board`.

## Agent Plugins

This directory is also a plugin for clients that support [Agent Plugins](https://agent-plugins.org/) 1.1.0. Point your client at `plugins/t-board` in this repository. The client handles sign-in.
