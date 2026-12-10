# ECLIPSE 7.1 (Project Dominion): audit and status

ECLIPSE 7.0 has not been built in this repository. The codebase is ECLIPSE 2.2 plus later
additions (Auto Setup, Moderation Center, protection profiles, ticket workflow, feature flags).
7.1 work is built on that code, extending existing systems instead of duplicating them.

## Audit: what already exists for each 7.1 objective

| # | Objective | Existing code to extend (not duplicate) | Status |
|---|-----------|------------------------------------------|--------|
| 1 | Command OS | `ui/componentsV2.ts` `panel()` is the shared panel framework | PARTIAL: hub with 5 real-data cards (Discord and dashboard). Not yet: a shared panel framework, full navigation, and a tile for every module |
| 2 | Staff operations and tasks | `modules/staff` (tiers, trust panel) | COMPLETE (not live-tested): Discord, dashboard, tests |
| 3 | Member directory and profiles | `economy` profile card, Moderation Center member risk | PARTIAL: dashboard directory done (search, paging, cases, risk, tier). Not yet: Discord directory panel, profile customisation |
| 4 | Customization studio | `builders`, `rolebuilder.ts`, `TicketBuilderPanel`, embed tools | NOT STARTED |
| 5 | Configuration history, compare, rollback | Backups cover Discord structure only; nothing covered bot settings | COMPLETE (not live-tested) |
| 6 | Monitoring and maintenance | `UptimeMonitor`, health checks, `core/flags.ts` | NOT STARTED |
| 7 | Discord panel ecosystem | Same shared `panel()` framework as objective 1 | NOT STARTED |
| 8 | Dashboard personalization and navigation | Nav groups in `src/Dashboard.tsx`, `--ecl-*` tokens in `src/index.css` | NOT STARTED |

## Objective 5: settings history (complete)

Snapshots every `cfg:*` settings group for one server, compares a revision with the current
settings, and rolls back safely.

- Engine: `bot/src/modules/backups/confighist.ts`
- Discord: `/backup config-save note:`, `/backup config-list`, `/backup config-diff id:`, `/backup config-restore id:`
- Dashboard API (all behind the existing per-server manage check):
  - `GET  /api/dash/guild/:id/config/revisions`
  - `POST /api/dash/guild/:id/config/revisions` body `{ note? }` (Administrator)
  - `GET  /api/dash/guild/:id/config/revisions/:rev/diff`
  - `POST /api/dash/guild/:id/config/revisions/:rev/restore` body `{ confirm: true }` (server owner)
- Dashboard: Server Tools → Settings History
- Tests: `bot/tests/confighist.test.ts`

Rules:
- Each server sees and restores only its own settings and revisions.
- Saving unchanged settings returns the latest revision instead of a duplicate.
- The 25 newest revisions per server are kept. A revision larger than 512 KB is refused.
- Rollback saves the current settings first and reports that revision number, so every rollback can be undone.
- Rollback is owner-only and needs confirmation in Discord and the dashboard. Save and rollback are audited.
- `cfg:backup` and `cfg:modreport` are excluded: they hold scheduled-job state, and restoring them would orphan jobs.
- No database migration: revisions live in the existing store (`cfgrev`, `cfgrevn` collections), which already syncs to Supabase.

Known limits:
- A module that caches its settings in memory may only pick up a rollback after a bot restart.
- Import and export of settings packages is not built yet.

## Objective 2: staff tasks (complete)

A shared to-do list per server, with an optional assignee.

- Engine: `bot/src/modules/staff/tasks.ts`. Store collections `stafftask` and `stafftaskn`. No migration.
- Discord, under `/staff` so the top-level command count stays at 95:
  - `/staff task-add title: user:`
  - `/staff task-list filter: open | done | mine`
  - `/staff task-done id:`
  - `/staff task-remove id:` (confirms, audited)
- Permission: Trusted Mod and above (`t: 2`).
- Rules: titles are trimmed and capped at 120 characters. A server holds at most 200 open tasks. Finishing is idempotent, so a second click does not change who finished the task.
- Tests: `bot/tests/staff-tasks.test.ts`.

- Dashboard: Staff → Staff Tasks. Add, list (open/done), mark done and remove. API under `/api/dash/guild/:id/staff/tasks`, same Trusted Mod rule.
- Dashboard tests: `bot/tests/staff-tasks-web.test.ts`.

Not built yet: due dates and reminders.

## Objective 1: Command OS (partial)

A hub that shows what needs attention, with each card opening the page that handles it.

- Data layer: `bot/src/web/commandos.ts`. Cards: moderation approvals waiting, open staff tasks, anti-nuke armed or off, backup count and latest, settings revisions and latest.
- Discord: `/staff command-os` (Trusted Mod and above).
- Dashboard: Overview → Command OS, with an Open button on each card that links to a real tab.
- Tests: `bot/tests/command-os.test.ts`.

Not built yet: the shared panel framework, Discord navigation between panels, cards for tickets, members and analytics, and any real-time status (the hub shows data at the time it's opened).

## Objective 3: member directory (partial)

Searchable, paged list of members with recorded case counts, last case, staff tier and risk score.

- Data layer: `bot/src/web/directory.ts`. Case counts come from one pass over the server's cases; risk is scored only for the members on the page shown.
- Dashboard: Moderation → Member Directory. Search by name, username or user ID. 25 members per page.
- Members come from the bot's member cache. On a large server the page says how many are loaded, so the rest are not hidden without notice.
- Tests: `bot/tests/directory.test.ts`.

Not built yet: a Discord directory panel, and member profile customisation.
