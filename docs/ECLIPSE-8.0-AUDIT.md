# ECLIPSE 8.0: Phase 1 infrastructure audit

Read-only inventory. No infrastructure was changed. Checked against the code at `3fb4162`.

## Inventory

| Area | What exists | Finding |
|------|-------------|---------|
| Gateway | One discord.js `Client` in `bot/src/runtime.ts` (`client.login`), plus a standalone entry in `bot/src/index.ts` (also logs in) | **Two login paths.** `deploy/ecosystem.config.cjs` runs one or the other, but nothing stops both starting, or the same token running on two hosts. |
| Sharding | None | Not needed at current size (about 9 servers). Discord requires sharding at 2,500 guilds. Adding it now would be complexity with no benefit. |
| Instance coordination | `bot/src/core/lease.ts` defines `InstanceLeaseManager` | **Unused.** Nothing imports it, so two running instances would both run scheduled jobs and moderation actions. |
| Persistence | `Store` (`bot/src/storage/store.ts`): in-memory maps, written to a local SQLite file, and mirrored to Supabase | Whole state is kept in memory. Supabase sync writes one shared row (`eclipse_store`, key `global_state`) with optimistic locking. Works for one instance; cost and contention grow with data, and two instances would fight over that row. |
| Guild config | `cfg:*` collections, mirrored per guild via `upsertGuildConfig` | Working. |
| Scheduled jobs | `bot/src/core/scheduler.ts`: polls the `jobs` collection every 15 s | **At-most-once.** A job is deleted before it runs, so a crash mid-job loses it. No retry and no dead-letter queue. |
| Timers | About 13 `setInterval` calls across modules and runtime | Several do not call `unref()`. Each runs in the same process, with no shared scheduler. |
| Caches | Member cache from discord.js; in-memory anti-raid join counts; in-memory undo state | Restart clears the join and undo state. Documented as a known limit. |
| Express / dashboard | `server.ts` (616 lines) and `dashboard-api.ts` (about 80 routes) | Dashboard and bot share one process. A dashboard crash can take the bot down with it. |
| Database | Supabase (`src/lib/db.js`), SQLite (`node:sqlite`), `supabase/schema.sql` | Two stores with overlapping roles. Spec asks for Postgres as the source of truth. A second database would need a written justification. |
| Hosting | `Dockerfile` (Node 22, 256 MB heap cap), `deploy/` (Oracle/GCP VM via PM2, `setup-vps.sh`) | Single instance by design. No health-check endpoint is verified against the running bot. |
| Tests | 406 unit and logic tests | No Discord, database or browser integration tests. No staging environment exists. |

## Duplicate implementations found

- **Two bot entry points:** `bot/src/index.ts` and `bot/src/runtime.ts` both create a Discord client. They should be one path.
- **Two database layers:** SQLite (`Store`) and Supabase (`src/lib/db.js`) both hold guild config and state.
- **Lease manager defined but unused:** `core/lease.ts` duplicates coordination the bot does not yet have.

## Findings that matter most

1. Running two instances would double-run moderation and scheduled jobs. Nothing prevents it today.
2. A crash during a scheduled job loses that job.
3. The dashboard and bot share a process, so one failure affects both.

## Not done, and why

- **Sharding:** not justified at current size.
- **Load tests and benchmarks:** need a staging environment, which does not exist. No benchmark numbers are claimed here.
- **Postgres migration:** needs a backup, a migration plan and your approval, and a second database needs a written justification.
- **Deleting code:** needs dependency analysis first. Start with the unused lease manager and the second entry point.

## Progress after the audit

- **Lease logic verified:** `bot/tests/lease.test.ts` shows that only one instance takes the lease, and the other takes over only after the first releases it. The test uses one shared store to stand in for Supabase, so it does not prove cross-host behaviour.
- **Wired into startup:** `startBot` now takes the lease before connecting (`claimLease` in `bot/src/runtime.ts`). A copy without the lease shows the new **standby** state and takes over when the other copy stops. A manual stop releases the lease.
- **Lease reads the shared record first:** before, a copy trusted its own local record and could run alongside another copy.
- **Likely cause of duplicate responses:** every copy of the bot that has a token connects on its own, so two running copies each answer every command. Not confirmed on your server. Check for copies in other hosts or Codespaces.
- **Known trade-off:** while a copy holds the lease but cannot reach Discord, it keeps the lease, so the other copy waits. This avoids duplicates; it can leave the bot offline longer.
- **Not verified live:** the gate is untested against real Discord or two real hosts.
- **Scheduler retry:** not changed. Retrying a job can repeat a side effect (for example a message), so it needs a per-job idempotency decision first.
