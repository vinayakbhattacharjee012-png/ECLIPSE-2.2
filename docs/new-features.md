# New features: Auto Setup, Moderation Center, ticket workflow, flags

## Auto Setup (`/setup`, Overview → Auto Setup)
- `/setup start` builds a plan from the live server and asks for confirmation. Only an Administrator can run it.
- Creates only what is missing. Existing channels and roles are reused by name (case and symbols ignored), never renamed or moved.
- Settings are written only where a module has none yet. Undo removes only unused items and settings nobody has changed.
- Anti-nuke is armed only when its setting is unset. A server that turned it off keeps it off.
- Subcommands: `start`, `status`, `history`, `cancel`, `rollback`.

## Moderation Center (`/modcenter`, Moderation → Moderation Center)
- Approval queue: when `modcenter` is on and approval is enabled, `/ban`, `/kick`, `/softban` and `/tempban` by non-owners become requests.
- A different staff member with Ban or Kick permission approves. Requests expire after 48 hours.
- A Discord refusal is recorded as `failed`, with no case.
- Member risk: a score out of 100, with each contributing fact listed. Built only from recorded cases, warnings, appeals and account facts.
- Turn approval off with `/modcenter config enabled:false`, or turn the `modcenter` flag off per server.

## Protection profiles (`/antinuke profile`)
- `relaxed`, `balanced`, `strict`. They set thresholds, recovery and auto-lock. They never change the punishment.

## Ticket workflow (`/ticket stage`, `/ticketnote`, Ticket Operations)
- Stages: open, assigned, in_progress, waiting, resolved. Closing stays the Close button.
- Allowed moves are configurable per server in Workflow. Unset servers use the defaults.
- Private notes are stored apart from the ticket. Only staff see them; the opener never does.

## Feature flags (`bot/src/core/flags.ts`)
- Per-server switches: `modcenter`, `ticketStages`, `autoSetup`, `antiNukeProfiles`. All default on.
- Only `modcenter` is checked in code so far. There is no command or dashboard control for flags yet.

## Known limits
- Anti-nuke undo steps and anti-raid join counts are still in memory.
- Behaviour is covered by unit tests only. Nothing here has run on a live server.
