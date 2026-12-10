# Web dashboard

The dashboard lives at `/dashboard`. It is a full-screen app: sign in with Discord, pick a server you own or can Manage Server on, and manage it from the sidebar.

## Layout

- **Top bar:** server name, command palette (Ctrl K), notifications, signed-in user and sign out.
- **Sidebar:** grouped sections (Overview, Community, Moderation, Tickets & Support, Automation, Staff, Events & Engagement, Protection, Server Tools). On phones and tablets it opens as a drawer.
- **Content:** one section at a time. Each section reads real server data through `/api/dash/guild/:id/...`.

## Where the numbers come from

Every figure is read from ECLIPSE's own records (cases, incidents, invite counters, the action log, the health endpoint). Nothing is simulated. When a feature has no data yet, the section says so instead of showing an example.

| Section | Source | Changes made here? |
|---|---|---|
| Control Center | `/control` | No (view only) |
| Bot activity | `/analytics` (action log, last 30 days) | No |
| Invites | `/invites` (invite counters) | No; turned on with `/invitelog` |
| Honeypot | `/honeypot` (setup and detections) | No; set up with `/honeypot` |
| Appeals | `/appeals` | No; decided in Discord |
| Suggestions | `/suggestions` | No; decided in Discord. Anonymous suggestions never show their author |
| Verification gate / quarantine | `/quarantine` | Yes |
| Anti-Raid, AutoMod, prefix, backups | `/api/dash/guild/:id` (settings) | Yes, with the same permission rules as the bot |
| System health | public `/health` | No; refreshes every 30 s |

The dashboard changes only settings the bot already allows, using the same permission rules as the slash commands. Setup for the honeypot, invites, appeals and suggestions stays in Discord, so each change is recorded where staff already work.

## Security

- Every `/api/dash/*` route needs a session cookie and re-checks, through the bot, that the person can manage that server on each request.
- Writes need the dashboard header and a CSRF token; there is a rate limit of 40 requests per 10 seconds per session.
- Discord tokens and secrets are never sent to the browser.

## Not in this pass

These were in the original brief and are not built yet: URL-addressed pages (`/dashboard/:server/:section`), a visual workflow builder, a Member Intelligence directory, Staff Operations, Customization Studio, an Integration Hub, and CSV export on the analytics pages. Ticket Builder and Ticket Manager were removed from the dashboard because they were never connected to a session.

## Tests

- `bot/tests/dashboard-modules.test.ts`: honeypot, invite, suggestion and appeal views, including the rule that anonymous suggestions never expose their author.
- A browser check (kept outside the repository) rendered every changed section at 1280, 768 and 390 px with mocked API data: no horizontal overflow, no page errors.
