# NEBULA — LEVELING 2.0 + MODERATION COMMANDS 2.0
## Combined Master Implementation Prompt for Gemini

```json
{
  "project": "NEBULA",
  "task": "Implement a complete, production-ready Leveling, Economy, Member Engagement, and Moderation Command upgrade, including a full redesign of all related dashboard panels and command responses.",
  "primary_goals": [
    "Build a reliable leveling system that preserves member XP, levels, rewards, and currency across restarts and deployments.",
    "Add a persistent virtual currency economy, custom rank cards, achievements, quests, and member progression.",
    "Generate personalized welcome banners when members join.",
    "Upgrade moderation commands such as ban, kick, timeout, warn, purge, and related actions with safer workflows, richer feedback, and complete auditability.",
    "Redesign all related dashboard panels and Discord command responses with a consistent premium NEBULA experience.",
    "Preserve all existing working functionality, data, integrations, and permissions."
  ],

  "implementation_rules": {
    "repository_first": [
      "Inspect the entire existing repository, architecture, commands, event handlers, database schemas, dashboard routes, permissions, and deployment setup before editing.",
      "Identify existing leveling, economy, welcome, and moderation implementations before creating anything new.",
      "Extend or refactor existing services where appropriate; do not create duplicate systems.",
      "Prepare a change plan and identify migration risks before modifying production data."
    ],
    "preservation": [
      "Never reset, overwrite, or silently discard existing member XP, levels, currency, cases, moderation records, or configuration.",
      "Do not remove working commands, APIs, panels, integrations, or permissions.",
      "Do not use in-memory state as the only source of truth for persistent data.",
      "Do not claim a feature is complete until its backend, command, dashboard, persistence, and tests work."
    ],
    "engineering": [
      "Use the project's existing supported database and deployment architecture.",
      "Use safe migrations, transactions, validation, server-side authorization, structured logs, and appropriate rate limits.",
      "Keep event handlers responsive; use queues for expensive image rendering or background work.",
      "Handle Discord API errors, missing permissions, hierarchy restrictions, rate limits, and partial failures clearly.",
      "Do not fabricate metrics, successful actions, audit evidence, or test results."
    ]
  },

  "module_A_leveling_and_progression": {
    "xp_system": [
      "Message XP with configurable random or fixed ranges",
      "Voice activity XP with configurable eligibility rules",
      "Per-member cooldowns and daily/weekly XP caps",
      "Channel and role XP multipliers",
      "Spam and XP-farming prevention",
      "Ignore bots, configured channels, AFK channels, and ineligible activity",
      "Configurable level curves: linear, exponential, and custom",
      "Progress-to-next-level display",
      "Level-up announcements with configurable channel and message",
      "Custom level-up embeds and images",
      "Multiple rewards per level",
      "Automatic role rewards with configurable stacking/removal policy",
      "Milestone rewards and prestige levels",
      "XP history and administrator adjustment history",
      "Server, weekly, monthly, and all-time leaderboards",
      "Leaderboard pagination and privacy controls",
      "Member progression profiles and level comparison",
      "XP restoration and validated import/export tools"
    ],
    "level_up_announcement": {
      "trigger": "Only after the level and associated reward transaction has been successfully committed.",
      "display": [
        "Member avatar and display name",
        "Previous level and new level",
        "XP gained and current progress",
        "Currency or reward earned, when applicable",
        "Optional rank card or custom announcement image",
        "Configurable server branding and message"
      ],
      "requirements": [
        "Prevent duplicate announcements for the same level transition.",
        "Do not announce a level-up if the database transaction failed.",
        "If Discord message delivery fails, preserve the progression and record the notification failure for retry where safe.",
        "Allow administrators to disable announcements or select a channel.",
        "Support custom messages and embeds without exposing private data."
      ]
    },
    "data_integrity": [
      "Persist XP, levels, reward claims, and progression records in the existing database.",
      "Use atomic updates and database transactions for XP and reward processing.",
      "Use unique transaction/event identifiers and idempotency protections.",
      "Handle concurrent message and voice events safely.",
      "Prevent duplicate level rewards and duplicate daily claims.",
      "Keep a history of XP grants, deductions, resets, and restorations.",
      "Use caching only for derived data, never as the sole source of truth.",
      "Create verified backups before migrations or destructive maintenance.",
      "Provide integrity checks and recovery tools.",
      "Never silently reset member progression."
    ],
    "migration_process": [
      "Inspect and back up existing progression data.",
      "Record pre-migration counts and representative balances.",
      "Migrate existing records without resetting them.",
      "Validate counts, levels, XP totals, and relationships after migration.",
      "Keep a rollback path until verification succeeds.",
      "Report migration results and any records that require manual review."
    ]
  },

  "module_B_currency_economy": {
    "currency": {
      "name": "Nebula Coins",
      "symbol": "NC"
    },
    "features": [
      "Persistent member wallets and balances",
      "Daily, weekly, and monthly claims",
      "Level-up, milestone, achievement, quest, and event rewards",
      "Configurable reward amounts and multipliers",
      "Member-to-member transfers with confirmation and cooldowns",
      "Transaction ledger with unique IDs and timestamps",
      "Economy leaderboard",
      "Wallet and transaction history commands",
      "Administrator grants and deductions with permission checks",
      "Currency recovery and audit tools",
      "Anti-duplicate claims and abuse detection",
      "Configurable transfer limits and economy rules"
    ],
    "safety": [
      "Use atomic balance updates and atomic transfers.",
      "Never trust client-provided balances or reward amounts.",
      "Validate all transactions server-side.",
      "Prevent duplicate transfers and reward claims.",
      "Do not allow negative balances unless explicitly configured as a supported mechanic.",
      "Record every administrative balance adjustment in the audit log."
    ]
  },

  "module_C_welcome_banners_and_profiles": {
    "welcome_banners": [
      "Automatically create a personalized banner when a member joins.",
      "Include avatar, display name, server name, server icon, and member number where available.",
      "Support configurable messages, fonts, colors, backgrounds, gradients, borders, and layouts.",
      "Provide multiple templates and a dashboard preview/editor.",
      "Support static banners and animation only where the existing rendering stack supports it reliably.",
      "Send the banner to a configured welcome channel.",
      "Optionally integrate welcome embeds, onboarding, configured welcome roles, and welcome DMs.",
      "Support rejoin detection and welcome logs.",
      "Use cached assets and background queues for rendering.",
      "Provide a reliable fallback banner if rendering fails.",
      "Validate uploaded assets and prevent unsafe file handling."
    ],
    "rank_cards_and_profiles": [
      "Custom rank cards with avatar, level, XP progress, server rank, and selected statistics",
      "Profile banners, themes, backgrounds, badges, and cosmetic frames",
      "Member profile and activity summaries",
      "Profile privacy controls",
      "Cosmetic previews and customization",
      "Achievement and prestige showcases"
    ]
  },

  "module_D_achievements_quests_shop_and_seasons": {
    "achievements": [
      "First message, first voice session, first level, and milestone achievements",
      "Daily, weekly, and monthly activity achievements",
      "Community participation and event achievements",
      "Achievement badges, points, rewards, progress, and history",
      "Rare and hidden achievements where configured"
    ],
    "quests": [
      "Daily, weekly, and monthly quests",
      "Custom server quests and challenges",
      "Progress tracking, expiry, rewards, and quest history",
      "Quest leaderboard and completion notifications"
    ],
    "shop": [
      "Virtual shop using Nebula Coins",
      "Rank card themes, profile backgrounds, avatar frames, and badges",
      "Inventory, item previews, equip/unequip, and purchase history",
      "Limited-time and seasonal cosmetics",
      "Admin-created items and configurable availability",
      "Purchase confirmation and safe refund controls"
    ],
    "seasons": [
      "Season start/end configuration",
      "Seasonal leaderboards, rewards, badges, and archives",
      "Weekly and monthly competitions",
      "Event registration and participation rewards",
      "Winner announcements and configurable rules"
    ]
  },

  "module_E_moderation_commands_2": {
    "command_design_principles": [
      "Make every moderation command consistent, clear, fast, and safe.",
      "Use slash-command options, autocomplete, sensible defaults, and helpful validation.",
      "Use ephemeral/private responses for sensitive staff feedback where appropriate.",
      "Provide public announcements only when configured by the server.",
      "Use consistent embeds, icons, colors, timestamps, and case references.",
      "Show the actual result returned by Discord; never claim an action succeeded before confirmation.",
      "Respect Discord permissions, role hierarchy, protected members, and bot permissions.",
      "Require confirmation for high-impact or bulk actions where appropriate.",
      "Make destructive actions explicit and auditable.",
      "Keep moderation command execution separate from presentation logic."
    ],
    "commands": {
      "ban": {
        "command": "/ban",
        "options": [
          "member",
          "reason",
          "delete_message_days where supported",
          "duration for temporary ban if implemented"
        ],
        "features": [
          "Pre-action target and permission validation",
          "Reason capture",
          "Optional configured DM notification",
          "Temporary ban expiry and safe unban scheduling where supported",
          "Case creation",
          "Audit log entry",
          "Success or failure response with case ID",
          "Clear handling for hierarchy and missing-permission errors"
        ]
      },
      "kick": {
        "command": "/kick",
        "options": ["member", "reason"],
        "features": [
          "Validate target and executor permissions",
          "Optional configured DM notification",
          "Create a moderation case",
          "Record the outcome and reason",
          "Return clear success or failure feedback"
        ]
      },
      "timeout": {
        "command": "/timeout",
        "options": ["member", "duration", "reason"],
        "features": [
          "Validate supported duration and Discord limits",
          "Display duration and expiry clearly",
          "Optional DM notification",
          "Create a case and schedule expiry tracking where needed",
          "Handle already-timed-out members safely"
        ]
      },
      "untimeout": {
        "command": "/untimeout",
        "options": ["member", "reason"],
        "features": [
          "Check current timeout state",
          "Remove timeout only when permitted",
          "Record action and case history",
          "Return clear result"
        ]
      },
      "warn": {
        "command": "/warn",
        "options": ["member", "reason"],
        "features": [
          "Persistent warning records",
          "Warning count and history",
          "Optional configured DM",
          "Configurable escalation policies",
          "Staff review before severe escalation when required",
          "Case reference and audit log"
        ]
      },
      "purge": {
        "command": "/purge",
        "options": [
          "amount",
          "user filter",
          "contains filter where supported",
          "bots-only filter",
          "attachments-only filter where supported"
        ],
        "features": [
          "Validate limits and Discord bulk-delete restrictions",
          "Preview the scope before large deletions",
          "Require confirmation for configured high-volume operations",
          "Report the actual number deleted",
          "Explain messages that could not be bulk-deleted",
          "Create an audit record without storing unnecessary message content"
        ]
      },
      "unban": {
        "command": "/unban",
        "options": ["user ID", "reason"],
        "features": [
          "Validate the user ID and current ban state",
          "Confirm the target before action where appropriate",
          "Record the unban in case history",
          "Return clear result"
        ]
      },
      "softban": {
        "command": "/softban",
        "options": ["member", "reason", "message deletion option where supported"],
        "features": [
          "Explain that this combines a ban and subsequent unban",
          "Validate permissions and target",
          "Use safe sequencing and record partial failures",
          "Do not report success if only part of the operation completed"
        ]
      },
      "additional_commands": [
        "/modlogs — view a member's moderation history",
        "/case — inspect a moderation case",
        "/cases — search cases with filters and pagination",
        "/reason — update a case reason with audit history",
        "/clearwarns — clear warnings with explicit confirmation and audit record",
        "/slowmode — configure channel slowmode",
        "/lock — lock a channel with permission validation",
        "/unlock — restore the configured channel state",
        "/nick — update a member nickname",
        "/role add — add a role with hierarchy checks",
        "/role remove — remove a role with hierarchy checks",
        "/unban — remove a ban",
        "/massban — optional carefully permission-gated bulk action with preview and confirmation",
        "/modstats — show staff moderation statistics from real records",
        "/modsettings — show or configure authorized moderation settings"
      ]
    },
    "case_management": [
      "Unique case ID",
      "Guild and target identifiers",
      "Executor identifier",
      "Action type",
      "Reason and timestamps",
      "Duration and expiry where applicable",
      "Actual execution outcome",
      "Related warning or escalation history",
      "Optional evidence references where supported",
      "Case notes and reason edits with audit history",
      "Search, filters, pagination, and member history",
      "Permission-controlled access",
      "Retention settings and privacy-aware data handling"
    ],
    "moderation_response_embeds": {
      "success": [
        "Action name and confirmed status",
        "Target member",
        "Moderator",
        "Reason",
        "Duration or expiry when applicable",
        "Case ID",
        "Timestamp"
      ],
      "failure": [
        "Clear error category",
        "Safe explanation of why the action failed",
        "No false success status",
        "Suggested permission or hierarchy correction when relevant"
      ],
      "design": [
        "Consistent NEBULA visual identity",
        "Readable field layout",
        "Appropriate action icons and status colors",
        "No excessive decoration",
        "Mobile-friendly formatting"
      ]
    },
    "permissions_and_safety": [
      "Check both the executor's permissions and the bot's permissions.",
      "Check role hierarchy and whether the bot can act on the target.",
      "Protect configured owners, administrators, and exempt roles according to explicit server policy.",
      "Do not let dashboard controls bypass command permissions.",
      "Apply server-side authorization to every API and interaction.",
      "Prevent unauthorized users from changing reasons, clearing warnings, or editing cases.",
      "Use rate limits and safeguards for bulk actions.",
      "Log denied attempts where appropriate without exposing sensitive information.",
      "Never fabricate actor identity if Discord audit information is incomplete."
    ]
  },

  "module_F_dashboard_redesign": {
    "design_direction": "Premium futuristic NEBULA interface with consistent visual language across progression, economy, welcome, and moderation.",
    "palette": {
      "background": "#080A12",
      "surface": "#101421",
      "secondary_surface": "#151B2B",
      "border": "#252D40",
      "primary": "#8B5CF6",
      "secondary": "#6366F1",
      "accent": "#22D3EE",
      "success": "#22C55E",
      "warning": "#F59E0B",
      "danger": "#EF4444",
      "text": "#F8FAFC",
      "muted": "#A1AABD"
    },
    "progression_panels": [
      "Progression Overview",
      "Leveling Configuration",
      "XP Rules",
      "XP Management",
      "Level Rewards",
      "Prestige Management",
      "Rank Card Designer",
      "Member Profiles",
      "Leaderboard Manager",
      "Currency Overview",
      "Economy Configuration",
      "Wallet Management",
      "Transaction History",
      "Daily and Weekly Rewards",
      "Shop Manager",
      "Inventory Manager",
      "Cosmetic Designer",
      "Achievement Manager",
      "Quest Manager",
      "Season Manager",
      "Competition Manager",
      "Welcome System",
      "Welcome Banner Designer",
      "Welcome Templates",
      "Activity Analytics",
      "Data Integrity",
      "Backup and Recovery",
      "Audit Logs",
      "Permissions and Settings"
    ],
    "moderation_panels": [
      "Moderation Overview",
      "Command Configuration",
      "Ban and Unban Management",
      "Kick Configuration",
      "Timeout Configuration",
      "Warning System",
      "Purge Controls",
      "Slowmode and Channel Controls",
      "Role and Nickname Moderation",
      "Temporary Action Scheduler",
      "Moderation Cases",
      "Member Moderation History",
      "Staff Activity",
      "Moderation Analytics",
      "Moderation Audit Logs",
      "Permissions and Exemptions"
    ],
    "ui_requirements": [
      "Redesign all related panels, not only the overview.",
      "Use reusable cards, tables, forms, dialogs, selectors, tabs, and status indicators.",
      "Show real database-backed metrics only.",
      "Make every toggle and form functional and persistent.",
      "Include loading, empty, success, and error states.",
      "Add search, filtering, sorting, and pagination where useful.",
      "Provide live previews for welcome banners and rank cards.",
      "Make the dashboard responsive on desktop, tablet, and mobile.",
      "Support keyboard navigation and accessible contrast.",
      "Avoid unnecessary animations and heavy rendering."
    ]
  },

  "module_G_commands_and_interactions": {
    "progression_commands": [
      "/rank",
      "/level",
      "/leaderboard",
      "/profile",
      "/xp",
      "/wallet",
      "/balance",
      "/daily",
      "/weekly",
      "/transfer",
      "/shop",
      "/inventory",
      "/buy",
      "/equip",
      "/achievements",
      "/quests",
      "/prestige",
      "/seasons",
      "/rewards",
      "/compare",
      "/activity"
    ],
    "interaction_requirements": [
      "Use consistent command naming and descriptions.",
      "Add autocomplete for member, role, channel, and case options where supported.",
      "Validate inputs before executing actions.",
      "Use ephemeral responses for private member balances and sensitive staff operations where appropriate.",
      "Provide clear permission errors and usage guidance.",
      "Avoid duplicate command registrations and preserve existing command compatibility."
    ]
  },

  "module_H_testing_and_release": {
    "progression_tests": [
      "XP persistence across bot restart",
      "XP persistence across deployment",
      "Concurrent XP updates",
      "Duplicate level-up prevention",
      "Duplicate reward prevention",
      "Currency transaction and transfer atomicity",
      "Migration preservation and rollback",
      "Leaderboard accuracy",
      "Welcome banner success and fallback",
      "Rank card rendering",
      "Anti-farming rules",
      "Permission checks"
    ],
    "moderation_tests": [
      "Ban, unban, kick, timeout, and untimeout success paths",
      "Warn and warning escalation",
      "Purge limits and actual deletion counts",
      "Hierarchy and missing-permission failures",
      "Temporary action expiry",
      "Duplicate command/event protection",
      "Case creation and audit history",
      "Unauthorized dashboard and command attempts",
      "Partial failure handling",
      "Rate limits and bulk-action safeguards"
    ],
    "release_requirements": [
      "Run unit, integration, and regression tests.",
      "Test using a controlled test server and simulated events.",
      "Do not run destructive tests on real communities.",
      "Verify database migrations and backup restoration before production deployment.",
      "Check command registration and dashboard responsiveness.",
      "Fix critical bugs before declaring completion.",
      "Provide deployment and rollback instructions."
    ]
  },

  "final_acceptance_criteria": [
    "Existing progression and moderation data are preserved.",
    "XP, levels, and currency persist across restarts and deployments.",
    "Level-up announcements trigger only after successful persistence.",
    "Welcome banners are generated with a working fallback.",
    "Rank cards, leaderboards, achievements, quests, and shop use real data.",
    "Moderation commands provide clear, accurate, permission-checked results.",
    "Every moderation action is recorded in the case/audit system.",
    "All related dashboard panels are redesigned and connected to real backend functionality.",
    "No duplicate services, fake metrics, placeholder controls, or silent data resets remain.",
    "Critical tests pass and limitations are documented."
  ],

  "final_directive": "Implement the combined upgrade in the existing NEBULA repository. Audit before editing, preserve all data and working features, plan and verify migrations, build the backend and Discord commands, redesign all related dashboard panels, and test every critical workflow. Do not merely create mockups or documentation. Do not claim completion for unimplemented or untested functionality. Finish with a report of changed files, database changes, commands, panels, tests, migration results, limitations, and deployment steps."
}
```

## Short execution instructions

1. Audit the existing repository before coding.
2. Preserve all current member progression, economy, and moderation records.
3. Implement the leveling, currency, welcome, and moderation upgrades together without duplicating existing services.
4. Redesign every related dashboard panel and Discord command response.
5. Test persistence, migrations, permissions, command outcomes, and failure handling.
6. Do not deploy until critical tests pass and a verified backup exists.
7. Provide a clear implementation report and list anything that remains incomplete.
