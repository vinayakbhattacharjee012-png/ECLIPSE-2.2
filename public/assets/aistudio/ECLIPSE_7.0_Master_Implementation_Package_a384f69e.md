# ECLIPSE 7.0 --- Master Implementation Package

## Verification 5.0 • Lifecycle Notifications • Bug Reporting • Bot Statistics • Command Structure

**Project objective:** Upgrade the existing ECLIPSE Discord bot and web
dashboard with four substantial systems while preserving working
functionality and the current architecture.

**Implementation rule:** Inspect the repository before changing code.
Reuse existing services, database connections, event handlers,
permission utilities, design components, and API contracts wherever
practical. Do not create duplicate services or ship mock functionality.

------------------------------------------------------------------------

# 1. Product scope

Implement these systems:

1.  **Verification 5.0** --- three setup modes and strict
    verification-first channel access.
2.  **Bot lifecycle notifications** --- DM the server owner when ECLIPSE
    joins or leaves a guild, where Discord permits delivery.
3.  **Bug reporting** --- `/bugreport` modal, private staff delivery,
    persistent report tracking, and staff actions.
4.  **Live bot statistics** --- `/botstats` with accurate runtime,
    network, reach, and historical metrics.
5.  **Command reference integration** --- update the existing
    category-based `/commands` interface.
6.  **Dashboard integration** --- expose the relevant configuration,
    moderation, reporting, and analytics controls.

# 2. Verification 5.0

## 2.1 Three modes

### QUICK VERIFY

For communities that want a straightforward entry flow.

-   Verification button and clear instructions.
-   Rules acknowledgement, if enabled.
-   Optional CAPTCHA/challenge.
-   Configurable verified and unverified roles.
-   Simple setup wizard and preview.
-   Clear success and failure responses.

### SMART VERIFY

For communities that need configurable checks and review.

-   CAPTCHA/challenge configuration.
-   Account-age policy.
-   Configurable cooldown and retry limits.
-   Risk indicators and suspicious-join review.
-   Configurable staff escalation.
-   Verification analytics and audit history.

### FORTRESS VERIFY

For communities that need the most configurable access-control workflow.

-   Multi-stage verification.
-   Challenge and rules stages.
-   Account-age policies.
-   Risk-based review queue.
-   Staff approval or rejection.
-   Raid-response integration.
-   Detailed audit logs and access-policy validation.

Risk indicators must be explainable and configurable. A weak signal must
not automatically be treated as proof of malicious activity or trigger
an irreversible punishment.

## 2.2 Native role selection

Use Discord's native Role Select components (for example,
`RoleSelectMenuBuilder` where compatible with the installed discord.js
version).

Allow administrators to select:

-   Verified role.
-   Unverified/restricted role.
-   Pending role, if used.
-   Staff review role.
-   Optional post-verification reward roles.

Requirements:

-   Show selected role names in the setup summary.
-   Persist role IDs in the existing server configuration store.
-   Restore saved selections when setup is reopened.
-   Allow authorized administrators to change or clear selections.
-   Validate role existence, hierarchy, managed-role restrictions, and
    the bot's ability to manage the role.
-   Never accept a role selection as proof that verification itself
    succeeded.

## 2.3 Verification-first access policy

**Before verification:** a new member must only be able to see and
access the configured verification channel. They must not be able to
access general text channels, voice channels, community channels, member
ticket panels, or other member-only areas.

**After successful verification:**

1.  Validate the server-side verification session.
2.  Perform the configured role transition.
3.  Confirm the role state.
4.  Grant access through Discord permissions.
5.  Record the successful transition.
6.  Trigger configured onboarding.

Build a permission audit and setup validator that checks:

-   `@everyone` channel permissions.
-   Category and channel overwrites.
-   Inherited permissions.
-   Other roles that could accidentally grant access.
-   Newly created channels and categories.
-   Bot role hierarchy and required permissions.

Do not overwrite staff or administrator access. Preserve existing
administrative permissions and provide a safe preview before applying
broad permission changes. Include a rollback or recovery path.

## 2.4 Session and reliability requirements

-   Server-side verification state; never trust a client-side success
    indicator.
-   Session expiration and restart-safe persistence.
-   Duplicate interaction protection.
-   Configurable cooldowns and retry limits.
-   Safe handling of Discord API failures.
-   Idempotent role transitions.
-   Recovery from partial role assignment failures.
-   Audit records for configuration and access changes.
-   Accessible alternative challenge path where practical.

## 2.5 Verification UI

Give each mode a distinct setup experience:

-   **Quick:** minimal, clean, violet-accented wizard.
-   **Smart:** blue-purple configuration interface with advanced
    settings and live preview.
-   **Fortress:** dark security command center with policy overview,
    review queue, and audit controls.

Discord panels should use supported Discord components and fit mobile
screens. The web dashboard should provide an embed preview, role
selectors where supported by the integration, channel configuration,
validation results, and deployment confirmation.

# 3. Bot installation lifecycle notifications

Keep bot-installation notifications separate from ordinary member
welcome/goodbye messages.

## 3.1 ECLIPSE added to a server

On a genuine guild-join event:

-   Identify the guild and owner when available.
-   Send the owner a personalized DM where Discord permits it.
-   Include the server name.
-   Introduce ECLIPSE's main capabilities.
-   Explain the recommended first setup steps.
-   Include configured links and interactive buttons.

Suggested message:

**🌑 ECLIPSE --- Successfully Connected!**

ECLIPSE has officially joined **{server_name}**.

Your community can now use ECLIPSE's moderation, verification, security,
automation, tickets, and utility features.

Start with the server setup and configure the access and protection
features that your community needs.

Suggested buttons:

-   Open Dashboard
-   Set Up Verification
-   View Commands
-   Support Server

## 3.2 ECLIPSE removed from a server

On a genuine guild-removal event, send the owner a polite DM where the
owner is known and delivery is possible.

Suggested message:

**🌑 ECLIPSE --- Server Disconnected**

ECLIPSE has been removed from **{server_name}**.

Thank you for giving ECLIPSE the opportunity to support your community.

If this was intentional, thank you for using ECLIPSE. If it was a
mistake, you can invite ECLIPSE again whenever you are ready.

Suggested buttons:

-   Re-invite ECLIPSE
-   Support Server

## 3.3 Lifecycle safeguards

-   Do not interpret a temporary gateway outage or shard reconnect as
    guild removal.
-   Handle unavailable owners and closed DMs gracefully.
-   Do not repeatedly send the same notification for duplicate event
    processing.
-   Respect Discord API rate limits.
-   Do not expose private guild data.
-   Store only the lifecycle metadata needed for reliability and
    diagnostics.
-   Use configured, valid dashboard, invite, and support URLs; never
    invent links.

## 3.4 Separate member welcome/goodbye feature

Optionally provide a separately configurable member lifecycle system:

-   Welcome new members in a configured channel.
-   Optional welcome DM.
-   Farewell message when a member leaves.
-   Custom message templates and placeholders.
-   Independent enable/disable settings for channel messages and DMs.
-   Preview and test-send controls.
-   Graceful handling of members whose DMs are closed.

Do not confuse a member leaving a server with ECLIPSE itself being
removed.

# 4. Bug reporting system

## 4.1 Member command

Create `/bugreport`.

Workflow:

1.  Member runs `/bugreport`.
2.  Bot opens a Discord modal.
3.  Modal collects a short description and optional context.
4.  Backend validates and stores the submission.
5.  Generate a unique report ID.
6.  Deliver the report to the configured private staff destination.
7.  Confirm submission ephemerally with the report ID.

Suggested modal fields:

-   **Brief description** --- required, short.
-   **Where did it happen?** --- optional.
-   **What did you expect to happen?** --- optional.

Do not ask members to submit passwords, tokens, or other secrets.
Validate lengths and sanitize rendered content to prevent mention abuse
and unsafe formatting.

## 4.2 Report record

Store the minimum useful fields in the existing database:

-   Unique report ID.
-   Created timestamp.
-   Reporter ID.
-   Guild ID, where applicable.
-   Description and optional context.
-   Feature/category, if selected.
-   Status.
-   Staff notes and status-change history.
-   Delivery state/reference, if available.

Use the existing database and migration approach. Do not introduce a
second database solely for bug reports.

## 4.3 Staff controls

Authorized staff can:

-   Mark as reviewing.
-   Mark as fixed.
-   Mark as duplicate.
-   Request more information.
-   Close the report.
-   Add internal notes.

Every action must check permissions and create an audit entry. Do not
expose private report contents in public channels.

## 4.4 Reporter feedback

Show:

-   Submission confirmation.
-   Unique report ID.
-   Current status where available.
-   Clear notice that the report was sent to the configured staff
    destination.

Handle missing report channels, delivery failures, duplicate
submissions, and database errors without falsely claiming success.

# 5. Live bot statistics

Create `/botstats` as a dedicated command with an interactive statistics
message.

## 5.1 Overview

Display, when available:

-   Bot name and avatar.
-   Online/operational state.
-   Application version and build.
-   Current process uptime.
-   Shard information.
-   Registered command count.

## 5.2 Network and runtime

Display actual measurements:

-   Gateway/WebSocket ping.
-   Recent latency samples and average.
-   Process uptime.
-   CPU usage.
-   Memory usage.
-   Runtime health.
-   Service health where monitored.

Label measurements with their source and collection time. Do not present
process uptime as service uptime.

## 5.3 Reach and cache

Display, with clear labels:

-   Guild/server count.
-   Cached user count.
-   Cached member count, if meaningful.
-   Cached channel count.
-   Cached role count.
-   Active shard count.

Distinguish cached counts from authoritative global counts. Do not imply
that partial cache values are complete totals.

## 5.4 Historical analytics

Where reliable metric collection exists, show:

-   Gateway latency history.
-   Service uptime history.
-   Runtime health history.
-   Resource utilization history.

Do not fabricate historical data. If history is not yet collected, show
"history collection not available yet" and begin collecting samples for
future charts.

## 5.5 Interactive controls

Suggested buttons:

-   Overview
-   Performance
-   Network
-   Features
-   Refresh

Use component interactions to update the existing message where
practical. Restrict detailed infrastructure diagnostics to authorized
administrators. Public output must never reveal credentials, environment
variables, private addresses, internal hostnames, or sensitive
operational details.

## 5.6 Performance and accuracy

-   Avoid expensive repeated API requests.
-   Reuse existing monitoring and metrics services.
-   Prevent duplicate collectors across shards or processes.
-   Make metrics shard-aware.
-   Add timestamps and graceful unavailable states.
-   Keep public and administrator-only metrics separate.

# 6. Command reference integration

Update the existing `/commands` category browser without replacing its
working navigation.

Recommended categories:

-   Home
-   Security
-   Moderation
-   Verification
-   Shogun Guard
-   Utility
-   Bug Report

The Verification category must describe the actual verification commands
and setup workflow. Utility must include `/botstats`. Bug Report must
explain `/bugreport`.

Generate command listings from the actual registered command definitions
where possible. Never display commands that do not exist or are not
enabled.

# 7. Recommended command structure

Use a small, discoverable top-level command set with subcommands for
related configuration. Avoid creating a separate top-level command for
every minor setting.

## 7.1 Recommended public command tree

``` text
/commands
  [category]

/verify
  start
  status
  help

/verifysetup
  create
  edit
  test
  deploy
  disable
  audit

/bugreport
  submit

/botstats
  overview
  performance
  network

/welcome
  preview
```

The command tree above is a product recommendation, not a claim that
these commands already exist. Implement only commands that are actually
wired to working handlers.

## 7.2 Recommended administrator command tree

``` text
/verification
  configure
  mode
  roles
  channel
  access-audit
  review
  history
  panel
  reset

/bugreports
  list
  view
  status
  note
  close

/welcomesetup
  configure
  channel
  dm
  preview
  test

/goodbyesetup
  configure
  channel
  dm
  preview
  test

/botstats
  admin
  health
```

Use Discord permission defaults and perform server-side authorization
for every privileged action. A hidden command or disabled button is not
an authorization boundary.

## 7.3 Command naming recommendations

-   Keep `/bugreport` as the simple member-facing entry point.
-   Keep `/botstats` as the simple public statistics entry point.
-   Use `/verification` for ongoing administration and `/verifysetup`
    for the guided setup flow.
-   Use `/welcomesetup` and `/goodbyesetup` for member lifecycle
    configuration.
-   Keep bot-installation lifecycle notifications automatic rather than
    requiring a manual command.
-   If the current project already has established command names,
    preserve them or provide aliases instead of breaking existing users.
-   Avoid redundant commands that do the same thing.
-   Use autocomplete and clear descriptions for complex subcommands.
-   Use ephemeral replies for private configuration, report
    confirmation, and sensitive status details.

# 8. Web dashboard integration

Add or improve these dashboard sections:

1.  Verification Center.
2.  Verification mode selector.
3.  Role Management.
4.  Channel Access Audit.
5.  Challenge Designer.
6.  Verification Analytics.
7.  Staff Review Queue.
8.  Bug Report Management.
9.  Bot Statistics.
10. Member Welcome Settings.
11. Member Goodbye Settings.
12. Activity and Audit Logs.

Dashboard requirements:

-   Real backend integration.
-   Responsive mobile layout.
-   Loading, empty, success, and error states.
-   Confirmation for destructive changes.
-   Permission-aware controls.
-   Live preview where appropriate.
-   No placeholder buttons or mock production data.
-   Preserve existing API contracts unless a versioned change is
    necessary.

# 9. Design direction

Use the existing ECLIPSE brand:

-   Obsidian black surfaces.
-   Deep violet and purple accents.
-   Subtle pink highlights.
-   Clear white typography.
-   Muted secondary text.
-   Consistent icons and spacing.

Discord embeds should be compact, readable, and mobile-friendly.
Dashboard motion should be subtle and should not reduce responsiveness
or accessibility.

# 10. Implementation and testing plan

Implement in controlled phases:

**Phase 0 --- Repository audit** - Map commands, events, services,
database tables, dashboard routes, and current verification behavior. -
Identify reusable components. - Document compatibility risks.

**Phase 1 --- Verification foundation** - Implement the three modes. -
Add native role selection. - Implement verification-first permissions
and access audit. - Test with controlled test accounts.

**Phase 2 --- Lifecycle notifications** - Add join/removal handling. -
Add owner DMs and delivery-failure handling. - Keep member
welcome/goodbye configuration separate.

**Phase 3 --- Bug reports** - Add modal, persistence, private delivery,
staff workflow, and audit trail.

**Phase 4 --- Statistics** - Add accurate metrics, sampling, interactive
views, and privacy boundaries.

**Phase 5 --- Command reference and dashboard** - Integrate actual
commands and real configuration controls. - Preserve existing navigation
and API compatibility.

**Phase 6 --- Release validation** - Run automated tests and controlled
Discord integration tests. - Verify permissions and role hierarchy. -
Test restarts, duplicate interactions, API failures, missing
channels/roles, and DM failures. - Document migrations, deployment
steps, rollback, and known limitations.

## Acceptance criteria

Do not mark the release complete until:

-   Unverified test members can access only the configured verification
    channel.
-   Verified members receive the intended access and roles.
-   All three verification modes work end-to-end.
-   Lifecycle DMs are attempted only on genuine guild join/removal
    events and failures are handled.
-   Bug reports persist and reach the configured private destination.
-   Staff report actions are permission-checked and audited.
-   Statistics are sourced from real measurements and clearly labeled.
-   Command reference entries match registered, working commands.
-   Dashboard controls call real backend functionality.
-   Existing ECLIPSE features continue to work.

**Final deliverable:** ECLIPSE 7.0 --- a production-ready upgrade
package integrating Verification 5.0, bot lifecycle notifications, bug
reporting, live bot statistics, recommended command organization, and
dashboard improvements without duplicating existing infrastructure.
