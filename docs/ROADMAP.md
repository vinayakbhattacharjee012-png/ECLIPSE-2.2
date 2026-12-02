# ECLIPSE 2.2 — Audit and Roadmap

Audit date: 2026-12-02. Source: the `main` branch at `13a2627`.

## 1. Audit: what exists today

| Area | Status | Where |
|---|---|---|
| Commands | 287 commands in 73 groups; all tests pass (144) | `bot/src/registry/defs.ts` |
| Moderation | Ban, kick, timeout, warn, jail, cases, notes, history, role, purge variants, mass ban, nuke | `bot/src/modules/moderation.ts`, `warnings.ts`, `jail/` |
| AutoMod | 11 rules, strikes and escalation, Discord-native sync (presets, words, invites, mention spam) | `automod.ts` |
| Anti-nuke / anti-raid | 20 guards, Beast Mode, Recovery, auto-lock, Jet Mode, join-surge quarantine, risk scoring | `security/` |
| Tickets | Panels, claim, priority, transcripts, participants, rename, move, close | `tickets/` |
| Verification | Button, captcha and hybrid gates, unverified role, auto-kick, logs, stats, scroll gate (4 presets) | `verification/` |
| Welcome | Welcome, leave and boost cards | `community.ts` |
| Role panels | Button and select role panels; reaction roles | `community.ts`, `reactionrole/` |
| Giveaways | Requirements, bonus entries, claim, reroll, pause, edit, panel | `giveaways/` |
| Leveling & economy | XP, level roles, leaderboards, economy, shop, profile | `economy.ts` |
| Automation | Workflows and triggers (command-based, no visual builder) | `registry` roots `workflow`, `trigger` |
| Embeds | Save, send, create (no in-bot builder UI) | `embed` root |
| Announcements | Scheduled one-off and repeating | `servertools/` |
| Logging | Five log categories with a panel | `logs/` |
| Backups | Snapshot, export, import, auto-backup, DM delivery | `backups/` |
| Dashboard (web) | Overview, Shield, Giveaways, Leveling, Jail, Quarantine, Backups; Discord login | `src/Dashboard*.tsx`, `dashboard-api.ts` |
| AI | Gemini chat, code, summarise, research (`ai` module) | `modules/ai.ts` |
| Storage | Supabase (one snapshot row + cfg tables); cold-data split to Turso was built and reverted | `storage/store.ts` |

## 2. Gaps against the request

| Requested | Gap |
|---|---|
| Self Roles dashboard | No web editor; no categories, expiry, scheduling, exclusive groups, or selection stats |
| Reaction Roles 2.0 | Multiple roles per reaction and exclusive groups are missing |
| Onboarding | No rules acceptance, interest picker, starter roles or templates |
| Verification dashboard | No re-verify controls or analytics charts |
| Ticket System 2.0 | No custom forms, ratings, inactivity reminders or staff analytics |
| Suggestions | Not built |
| Giveaways | No scheduled giveaways, history or entry analytics |
| Leveling & economy | No XP multipliers or transfer limits |
| Automation Builder | No visual builder; no conditions, cooldowns or execution history UI |
| Embed Builder | No live preview in Discord; the web preview component exists |
| Logging dashboard | No search, filters or export |
| Analytics | No charts, no daily, weekly or monthly reports, no export |
| AI moderation | Gemini is chat only; no moderation assistant, no confidence thresholds, no human review queue |
| Dashboard navigation (20 sections) | Seven sections exist; the rest would be empty and are not added yet |

## 3. Problems found in the audit

1. **Dashboard sessions are in memory.** Everyone logs in again after every restart, including the daily RAM reset.
2. **The database is one growing row.** Every save rewrites all of it. Turso was the planned fix, and it was reverted at your request.
3. **Dashboard write checks rely on a header.** `x-eclipse-dash` blocks cross-site form posts, but there is no CSRF token. Add one before exposing more write actions.
4. **Rate limits are in memory.** They reset on restart and are per process.
5. **Supabase row-level security is on, with no policies.** Only the secret key can read the tables. That is safe, but it means no client can ever read them directly.
6. **The repo has been edited from several places** (this chat, AI Studio, and an uploaded snapshot). Pull before each change.

## 4. Roadmap (by impact, lowest risk first)

**Phase A: stability and security (1–2 days)**
- Store dashboard sessions in Supabase, so logins survive restarts.
- Add a CSRF token to dashboard writes.
- Move rate limits to the same store.
- Add a retention job: delete logs older than 30 days, keep the last N backups per server.

**Phase B: visible features with the existing data (3–4 days)**
- Analytics page: charts and daily, weekly and monthly totals from `security_logs`-style records already in the store. CSV export.
- Logging page: search, filter by category and user, export.
- Giveaway history and entry analytics.
- Verification analytics and a re-verify action.

**Phase C: new modules (1 week each)**
- Suggestions: panel, up/down votes, approval states, anonymous option.
- Onboarding: rules acceptance, interest picker, starter roles, templates.
- Self Roles editor: categories, max and min selections, exclusive groups, expiry, preview.
- Ticket forms, ratings and inactivity reminders.

**Phase D: intelligence (after A–C)**
- AI moderation assistant: explains actions and summarises incidents. It suggests only. Every destructive action still needs staff confirmation through the existing checks.
- Confidence thresholds, and a human-review queue for uncertain cases.

**Not planned:** the full 20-section navigation, a visual automation builder, and paid infrastructure. Each would need your approval first.

## 5. Notes for every phase
- Every new feature gets tests, and every dashboard control must be checked against the bot's real handlers.
- No production statistics are shown until they come from stored data.
- Existing commands are not renamed or removed.
