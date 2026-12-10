# NEBULA — LEVELING + MODERATION UI/UX REDESIGN MASTER PROMPT
## Dedicated Design and Frontend Implementation Brief for Gemini

```json
{
  "project": "NEBULA",
  "task": "Create a complete premium UI/UX redesign for the Leveling, Economy, Welcome, Member Profile, and Moderation experience across the NEBULA dashboard and Discord interactions.",
  "design_goal": "A polished, futuristic, professional SaaS control center. The interface must feel cohesive, fast, clear, accessible, and production-ready—not like a generic AI-generated dashboard.",

  "1_DESIGN_FOUNDATION": {
    "visual_direction": [
      "Premium dark interface",
      "Futuristic but restrained",
      "Clear information hierarchy",
      "Consistent spacing and alignment",
      "Minimal visual clutter",
      "Strong typography and readable data",
      "Subtle transitions only where they improve feedback",
      "Responsive layouts for desktop, tablet, and mobile"
    ],
    "colors": {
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
    "design_tokens": [
      "Define reusable color, spacing, radius, typography, shadow, and motion tokens.",
      "Use consistent button sizes, input heights, card padding, table density, and modal layouts.",
      "Use accessible contrast and visible focus states.",
      "Use a consistent icon family and avoid mixing unrelated icon styles.",
      "Use monospace styling only for IDs, case numbers, timestamps, and technical values."
    ]
  },

  "2_GLOBAL_DASHBOARD_SHELL": {
    "redesign": [
      "Sidebar navigation with clear module grouping",
      "Collapsible sidebar on desktop",
      "Mobile navigation drawer",
      "Top bar with server selector, breadcrumbs, notifications, and account controls",
      "Consistent page headers with title, description, and primary action",
      "Responsive content grid",
      "Global search where supported",
      "Consistent confirmation dialogs and toast notifications",
      "Clear loading skeletons, empty states, error states, and retry actions"
    ],
    "navigation_groups": {
      "overview": ["Overview"],
      "community": ["Leveling", "Economy", "Member Profiles", "Welcome System", "Achievements", "Quests", "Shop", "Seasons"],
      "moderation": ["Moderation Overview", "Commands", "Cases", "Member History", "Staff Activity", "Moderation Settings"],
      "system": ["Analytics", "Audit Logs", "Data Integrity", "Backups", "Permissions", "Settings"]
    }
  },

  "3_LEVELING_UI": {
    "overview_page": [
      "Total participating members",
      "XP earned over selected period",
      "Level-up count",
      "Most active members",
      "Recent level-ups feed",
      "Level distribution chart",
      "XP activity chart",
      "Top members leaderboard preview",
      "Quick links to XP rules and rewards"
    ],
    "configuration_page": [
      "Message XP settings",
      "Voice XP settings",
      "Cooldown controls",
      "Daily and weekly caps",
      "Channel and role multipliers",
      "Ignored channels and roles",
      "Anti-farming settings",
      "Level curve selector with visual preview",
      "Level-up announcement channel and message editor",
      "Save, reset-to-default, and unsaved-change states"
    ],
    "rewards_page": [
      "Visual level reward timeline",
      "Level threshold editor",
      "Role reward selector",
      "Currency reward configuration",
      "Multiple rewards per level",
      "Reward stacking/removal policy",
      "Validation for duplicate or conflicting rewards"
    ],
    "leaderboard_page": [
      "Server leaderboard",
      "Weekly, monthly, and all-time tabs",
      "Search and pagination",
      "Member avatar, name, level, XP, and rank",
      "Clear empty and loading states",
      "Privacy-aware display options"
    ],
    "member_progress_page": [
      "Member profile header",
      "Rank card preview",
      "Current level and XP progress",
      "XP and level history",
      "Earned rewards",
      "Achievements and prestige",
      "Authorized admin adjustment controls with confirmation and audit note"
    ]
  },

  "4_RANK_CARD_AND_PROFILE_DESIGNER": {
    "features": [
      "Live rank card preview",
      "Template gallery",
      "Background and gradient selection",
      "Font and text color controls",
      "Progress bar style",
      "Avatar frame and badge placement",
      "Profile banner preview",
      "Cosmetic showcase",
      "Reset-to-default option",
      "Save and publish workflow"
    ],
    "requirements": [
      "Preview must reflect the selected settings.",
      "Clearly distinguish saved settings from unsaved edits.",
      "Validate image uploads and show rendering failures.",
      "Provide a fallback template.",
      "Do not show fabricated member statistics in previews; use clearly labeled sample data."
    ]
  },

  "5_ECONOMY_UI": {
    "overview": [
      "Total currency in circulation",
      "Active wallets",
      "Transactions over time",
      "Reward distribution",
      "Recent transactions",
      "Economy health indicators based on real data"
    ],
    "pages": [
      "Economy configuration",
      "Wallet lookup",
      "Transaction ledger",
      "Daily and weekly rewards",
      "Reward multipliers",
      "Shop manager",
      "Inventory and cosmetic manager",
      "Economy leaderboard"
    ],
    "interaction_design": [
      "Search members and inspect wallet history.",
      "Use clear positive/negative transaction labels.",
      "Show transaction IDs and timestamps.",
      "Require confirmation and a reason for administrative balance changes.",
      "Show purchase previews and confirmation before spending currency.",
      "Make failed transactions visible and do not update the UI as if they succeeded."
    ]
  },

  "6_WELCOME_BANNER_DESIGNER": {
    "layout": [
      "Large live banner preview",
      "Template gallery",
      "Avatar and member-name placement controls",
      "Server name, server icon, and member number toggles",
      "Welcome message editor",
      "Font, color, background, gradient, border, and layout controls",
      "Image upload and asset library",
      "Welcome channel selector",
      "Fallback template configuration",
      "Preview with sample member data",
      "Save and test-render actions"
    ],
    "requirements": [
      "Keep preview and final rendering visually consistent.",
      "Show rendering progress and clear failures.",
      "Never block the rest of the dashboard while rendering.",
      "Validate uploaded files and provide safe fallback behavior."
    ]
  },

  "7_ACHIEVEMENTS_QUESTS_SHOP_AND_SEASONS_UI": {
    "achievement_manager": [
      "Achievement list with search and filters",
      "Create/edit achievement form",
      "Badge and reward preview",
      "Unlock conditions",
      "Member completion statistics",
      "Enable/disable controls"
    ],
    "quest_manager": [
      "Daily, weekly, monthly, and custom quest tabs",
      "Quest builder",
      "Objective and progress configuration",
      "Reward preview",
      "Expiry and availability settings",
      "Completion analytics"
    ],
    "shop_manager": [
      "Visual item catalog",
      "Create/edit item workflow",
      "Cosmetic preview",
      "Price and availability controls",
      "Inventory and purchase history",
      "Limited-time item scheduling"
    ],
    "season_manager": [
      "Season overview",
      "Start/end configuration",
      "Leaderboard preview",
      "Reward configuration",
      "Season history and archive",
      "Competition results"
    ]
  },

  "8_MODERATION_UI": {
    "moderation_overview": [
      "Moderation actions over selected period",
      "Open and recent cases",
      "Warnings, timeouts, kicks, and bans breakdown",
      "Recent staff activity",
      "Action trend charts",
      "Quick access to common moderation tools",
      "All metrics must come from actual records"
    ],
    "command_configuration": [
      "Dedicated settings for ban, unban, kick, timeout, untimeout, warn, purge, slowmode, lock, unlock, nickname, and role actions",
      "Enable/disable controls where supported",
      "Default reason requirements",
      "Notification and DM preferences",
      "Confirmation requirements",
      "Role and channel exemptions",
      "Permission configuration",
      "Clear explanation of each setting"
    ],
    "moderation_cases": [
      "Searchable and filterable case table",
      "Filters for action, moderator, member, date, and status",
      "Case ID, target, moderator, action, reason, and timestamp",
      "Case detail drawer or page",
      "Reason editing with audit history",
      "Staff notes with access controls",
      "Pagination and export where authorized"
    ],
    "member_moderation_history": [
      "Member summary",
      "Warnings and active timeouts",
      "Ban/kick history where available",
      "Case timeline",
      "Staff notes with permission checks",
      "Clear separation between verified records and unavailable information"
    ],
    "staff_activity": [
      "Moderator action counts",
      "Action breakdown",
      "Recent activity feed",
      "Date filters",
      "Privacy-aware staff analytics",
      "No public staff ranking unless explicitly enabled by server administrators"
    ]
  },

  "9_DISCORD_COMMAND_RESPONSE_DESIGN": {
    "consistent_embed_system": [
      "Use a shared embed builder and shared response components.",
      "Use consistent NEBULA colors, titles, icons, field ordering, and timestamps.",
      "Keep embeds compact and readable on mobile.",
      "Use ephemeral/private responses for sensitive staff feedback where appropriate.",
      "Use configured public announcements separately from private staff confirmations."
    ],
    "ban_response": [
      "Confirmed action status",
      "Target member and user ID",
      "Moderator",
      "Reason",
      "Case ID",
      "Message deletion setting where applicable",
      "Timestamp"
    ],
    "kick_response": [
      "Confirmed action status",
      "Target member",
      "Moderator",
      "Reason",
      "Case ID",
      "Timestamp"
    ],
    "timeout_response": [
      "Confirmed action status",
      "Target member",
      "Moderator",
      "Duration and expiry",
      "Reason",
      "Case ID"
    ],
    "warn_response": [
      "Confirmed warning status",
      "Target member",
      "Moderator",
      "Reason",
      "Warning count",
      "Case ID"
    ],
    "purge_response": [
      "Actual number of messages deleted",
      "Applied filters",
      "Channel",
      "Moderator",
      "Timestamp",
      "Any messages that could not be deleted"
    ],
    "failure_response": [
      "Clear failure status",
      "Safe explanation",
      "Permission or hierarchy issue where relevant",
      "No false success message"
    ],
    "interaction_requirements": [
      "Use confirmation buttons for configured high-impact actions.",
      "Disable or expire confirmation controls after use.",
      "Prevent duplicate execution from repeated button clicks.",
      "Check permissions again on the server when a confirmation is submitted.",
      "Never rely on hidden or disabled UI controls as the security boundary."
    ]
  },

  "10_SHARED_COMPONENT_LIBRARY": {
    "components": [
      "PageHeader",
      "MetricCard",
      "ChartCard",
      "DataTable",
      "FilterBar",
      "SearchInput",
      "Pagination",
      "StatusBadge",
      "MemberAvatar",
      "MemberSelector",
      "RoleSelector",
      "ChannelSelector",
      "DurationInput",
      "ReasonInput",
      "RewardEditor",
      "LevelProgress",
      "RankCardPreview",
      "BannerPreview",
      "TransactionRow",
      "CaseTimeline",
      "ConfirmationDialog",
      "PermissionGate",
      "EmptyState",
      "ErrorState",
      "LoadingSkeleton",
      "ToastNotification"
    ],
    "rules": [
      "Build reusable components instead of duplicating UI patterns.",
      "Use the existing frontend framework and design conventions where practical.",
      "Keep business logic out of presentational components.",
      "Use typed data contracts where the project supports them.",
      "Handle loading, error, empty, and success states consistently."
    ]
  },

  "11_RESPONSIVE_AND_ACCESSIBLE_DESIGN": {
    "requirements": [
      "Desktop: full sidebar and efficient multi-column layouts.",
      "Tablet: adaptive navigation and reduced column density.",
      "Mobile: single-column layouts, compact tables, usable drawers, and touch-friendly controls.",
      "Keyboard-accessible navigation and dialogs.",
      "Visible focus indicators.",
      "Accessible color contrast.",
      "Labels and helper text for form controls.",
      "Respect reduced-motion preferences.",
      "Do not rely on color alone to communicate status."
    ]
  },

  "12_FUNCTIONALITY_AND_DATA_RULES": {
    "must_work": [
      "Every button must perform its stated action.",
      "Every form must validate and submit to the real backend.",
      "Every toggle must persist its setting.",
      "Every table must use real data and correct pagination.",
      "Every chart must use real, correctly scoped data.",
      "Every preview must accurately represent the saved configuration.",
      "Every destructive action must have appropriate confirmation and authorization.",
      "Show success only after the backend confirms success.",
      "Refresh or update displayed data after confirmed mutations."
    ],
    "security": [
      "Enforce permissions server-side for every dashboard action.",
      "Do not expose secrets, tokens, private member data, or unauthorized moderation notes.",
      "Validate IDs and inputs on the server.",
      "Protect against unauthorized cross-server access.",
      "Record sensitive administrative changes in audit logs."
    ]
  },

  "13_IMPLEMENTATION_WORKFLOW": {
    "phase_1": "Audit the existing dashboard, frontend components, routes, APIs, Discord command responses, design tokens, and permissions.",
    "phase_2": "Create the shared design system and global dashboard shell.",
    "phase_3": "Redesign leveling, economy, rank cards, profiles, and welcome banner pages.",
    "phase_4": "Redesign achievements, quests, shop, and season pages.",
    "phase_5": "Redesign moderation overview, command configuration, cases, member history, and staff activity.",
    "phase_6": "Implement consistent Discord embed and interaction response components.",
    "phase_7": "Connect all screens to real backend APIs and persistent settings.",
    "phase_8": "Test responsive behavior, accessibility, permissions, error states, and existing feature regressions."
  },

  "14_ACCEPTANCE_CRITERIA": [
    "All requested pages and related panels are redesigned consistently.",
    "The design works on desktop, tablet, and mobile.",
    "All controls are connected to real functionality.",
    "No fake metrics, dead buttons, placeholder charts, or decorative-only toggles remain.",
    "Discord moderation responses share a consistent polished design.",
    "Rank card and welcome banner previews work.",
    "Permissions and private data are enforced server-side.",
    "Existing features and routes remain functional.",
    "Critical UI and integration tests pass.",
    "The final build completes successfully."
  ],

  "final_directive": "Implement this as a real UI/UX redesign in the existing NEBULA repository. Audit first, reuse the project's existing architecture, preserve working features, and connect every designed control to real backend functionality. Do not stop at mockups. Do not replace working pages with static prototypes. Do not invent data or claim tests passed unless they were run. Finish with a report of redesigned pages, reusable components, connected APIs, responsive checks, accessibility checks, tests, and remaining limitations."
}
```

## Short instructions for Gemini

1. Audit the existing frontend and backend before changing the UI.
2. Redesign all leveling, economy, welcome, profile, achievement, quest, shop, and moderation panels.
3. Redesign Discord moderation embeds and confirmation interactions.
4. Use the NEBULA design system consistently across every page.
5. Connect every control to real backend functionality; no mock buttons or fake metrics.
6. Preserve existing routes, features, permissions, and data.
7. Test desktop, tablet, mobile, accessibility, and regression behavior.
8. Report completed pages, components, integrations, tests, and anything unfinished.
