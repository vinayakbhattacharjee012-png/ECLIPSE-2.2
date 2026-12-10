# NEBULA --- ULTIMATE COMPLETE REDESIGN & ENGINEERING MASTER PROMPT

Copy this entire prompt into Gemini Neon in Google AI Studio with the
NEBULA repository available.

``` json
{
  "project": "NEBULA",
  "task": "Complete platform redesign, dashboard rebuild, Discord ping command center redesign, SQLite backup center redesign, backend integration and production optimization",
  "redesign_scope": "FULL_REDESIGN",
  "implementation_mode": "FULL_IMPLEMENTATION",
  "primary_goal": "Transform NEBULA into a premium, professional, futuristic database and infrastructure management platform with a completely redesigned dashboard, Discord interactive popup, reliable SQLite backup management and production-quality engineering.",
  "core_instructions": {
    "inspect_before_building": true,
    "analyze_existing_repository": true,
    "identify_existing_components": true,
    "identify_existing_database_and_backup_logic": true,
    "preserve_working_backend": true,
    "preserve_existing_api_contracts": true,
    "avoid_duplicate_services": true,
    "avoid_fake_functionality": true,
    "avoid_mock_data_in_production": true,
    "remove_outdated_ui_only_when_safe": true,
    "build_complete_responsive_experience": true,
    "implementation_required": true,
    "do_not_stop_at_design_mockups": true,
    "test_all_major_features": true,
    "maintain_backward_compatibility": true,
    "document_architectural_changes": true
  },
  "brand_identity": {
    "name": "NEBULA",
    "identity": "Premium universal database and infrastructure platform",
    "visual_direction": "Deep-space minimalism, enterprise-grade control center, futuristic technology",
    "theme": "Dark-first",
    "background": "#080A12",
    "surface": "#101421",
    "surface_secondary": "#151B2B",
    "border": "#252D40",
    "primary": "#8B5CF6",
    "secondary": "#6366F1",
    "accent": "#22D3EE",
    "success": "#22C55E",
    "warning": "#F59E0B",
    "danger": "#EF4444",
    "text_primary": "#F8FAFC",
    "text_secondary": "#A1AABD",
    "typography": "Modern readable sans-serif with monospace for technical identifiers",
    "design_rules": [
      "Consistent spacing and typography",
      "Premium icons instead of random emojis",
      "Subtle gradients only where useful",
      "Refined borders and restrained shadows",
      "Smooth transitions and micro-interactions",
      "Excellent visual hierarchy",
      "No excessive glassmorphism",
      "No overcrowded cards",
      "No generic AI-generated dashboard appearance",
      "Accessible contrast and readable data",
      "Professional enterprise-grade presentation"
    ]
  },
  "dashboard_redesign": {
    "instruction": "Rebuild the complete dashboard experience with a new information architecture and consistent design system.",
    "layout": {
      "sidebar": {
        "style": "Collapsible premium navigation",
        "sections": [
          "Overview", "Databases", "Providers", "Data Explorer", "Backups",
          "Synchronization", "Security Center", "Access Control", "Automation",
          "Monitoring", "Analytics", "Developer Tools", "Audit Logs", "Settings"
        ],
        "features": [
          "Active navigation indicators", "Custom icons", "Expandable groups",
          "Responsive mobile navigation", "Workspace switcher", "User profile and account menu"
        ]
      },
      "topbar": [
        "Global search", "Workspace selector", "System status indicator",
        "Notifications", "Quick actions", "User profile menu"
      ],
      "main_content": "Spacious responsive content area with consistent page headers, breadcrumbs, filters and contextual actions."
    },
    "overview_page": {
      "title": "Infrastructure Overview",
      "components": [
        "Total registered databases", "Connected providers", "Database health",
        "Storage utilization", "Backup status", "Synchronization status",
        "Recent activity timeline", "Connection latency", "Recent security events",
        "System resource overview", "Quick action launcher", "Provider health overview"
      ],
      "visualizations": [
        "Storage usage chart", "Connection activity chart",
        "Backup history chart", "System health timeline"
      ],
      "requirements": [
        "Use real backend data",
        "Show loading and empty states",
        "Show understandable error states",
        "Never invent health metrics",
        "Distinguish unavailable data from zero values"
      ]
    },
    "database_management": {
      "features": [
        "Database registry", "Database connection status", "Provider association",
        "Database details", "Table explorer", "Schema viewer", "Query history",
        "Connection diagnostics", "Database activity", "Storage statistics",
        "Database configuration"
      ],
      "design": "Professional database administration interface with searchable tables, filters, clear status indicators and safe action confirmations."
    },
    "provider_management": {
      "features": [
        "Provider directory", "Connect provider", "Provider connection status",
        "Connection diagnostics", "Provider details", "Credential management",
        "Provider-specific configuration", "Last successful connection",
        "Provider activity history"
      ],
      "requirements": [
        "Only implement integrations supported by documented APIs",
        "Encrypt stored credentials",
        "Never expose secrets in the UI",
        "Display unsupported capabilities honestly"
      ]
    },
    "security_center": {
      "features": [
        "Security overview", "Access activity", "API key management",
        "Session management", "Permission groups", "Audit history",
        "Credential rotation reminders", "Security alerts",
        "Emergency access revocation", "Sensitive operation approval"
      ],
      "design": "Enterprise security control center with clear severity levels and detailed event explanations."
    },
    "monitoring": {
      "features": [
        "Provider availability", "Database connection health", "Latency monitoring",
        "Backup execution status", "Synchronization health", "Failed operation history",
        "Service activity", "Incident timeline"
      ],
      "requirements": [
        "Use actual collected metrics",
        "Display timestamps and time zones",
        "Avoid fabricated uptime percentages",
        "Show last successful data collection time"
      ]
    }
  },
  "discord_ping_popup_redesign": {
    "instruction": "Completely redesign the Discord bot ping response and interactive popup menu. Treat it as a premium miniature NEBULA command center, not a basic ping embed.",
    "visual_identity": {
      "style": "Compact futuristic infrastructure control panel",
      "colors": ["#080A12", "#101421", "#8B5CF6", "#6366F1", "#22D3EE"],
      "layout": "Clean, structured, compact, premium",
      "use_custom_emojis": true,
      "avoid_excessive_emojis": true
    },
    "ping_response": {
      "header": "NEBULA SYSTEM STATUS",
      "show": [
        "Bot online status", "WebSocket heartbeat latency", "API response latency",
        "Database connection status", "Active provider status when available",
        "Bot version", "System uptime", "Current timestamp"
      ],
      "requirements": [
        "Use actual measured values",
        "Do not confuse API latency with Discord heartbeat latency",
        "Do not expose internal secrets or infrastructure credentials",
        "Use clear status labels",
        "Keep response visually compact"
      ]
    },
    "interactive_menu": {
      "style": "Discord-native interactive components",
      "main_menu": [
        {"label": "Dashboard", "description": "Open the NEBULA control center", "action": "Open the configured dashboard URL"},
        {"label": "Databases", "description": "View registered databases", "action": "Show authorized database overview"},
        {"label": "Providers", "description": "Inspect provider connections", "action": "Show provider status"},
        {"label": "Backups", "description": "Inspect backup activity", "action": "Show backup overview"},
        {"label": "Security", "description": "View platform security status", "action": "Show authorized security summary"},
        {"label": "Monitoring", "description": "View system health", "action": "Show monitoring summary"},
        {"label": "Analytics", "description": "Inspect infrastructure analytics", "action": "Show available analytics"},
        {"label": "Help", "description": "Explore NEBULA commands", "action": "Display command documentation"}
      ],
      "interaction_requirements": [
        "Use Discord-native buttons and select menus appropriately",
        "Use ephemeral responses for private information",
        "Validate permissions on every sensitive action",
        "Handle expired interactions",
        "Handle API failures gracefully",
        "Provide clear loading and error feedback",
        "Prevent unauthorized access to database information",
        "Do not put destructive operations directly in the ping menu"
      ]
    }
  },
  "sqlite_backup_panel": {
    "instruction": "Completely redesign the backup panel around SQLite backup management. SQLite must be treated as a real backup target with reliable file handling, validation and recovery workflows.",
    "panel_identity": {
      "title": "Backup & Recovery Center",
      "subtitle": "Manage, verify, protect and restore your NEBULA database backups",
      "style": "Premium database administration interface"
    },
    "overview": {
      "cards": [
        "Total backup files", "Latest successful backup", "Backup storage used",
        "Last verification result", "Backup schedule status", "Available recovery points"
      ],
      "requirements": [
        "Use actual SQLite backup metadata",
        "Show accurate file sizes",
        "Show timestamps",
        "Display failed and incomplete backups separately",
        "Never mark an unverified backup as verified"
      ]
    },
    "backup_management": {
      "features": [
        "Create backup", "Manual backup", "Scheduled backup", "Backup history",
        "Backup details", "Rename backup", "Delete backup with confirmation",
        "Download backup when authorized", "Verify backup integrity", "Restore backup",
        "Backup notes", "Backup labels", "Search and filter backups",
        "Refresh backup list", "Backup operation progress"
      ]
    },
    "sqlite_engine": {
      "database_type": "SQLite",
      "requirements": [
        "Use SQLite supported backup mechanisms or a safe SQLite backup API",
        "Do not blindly copy an active database file",
        "Handle WAL mode and associated files correctly",
        "Use consistent snapshots",
        "Validate SQLite database integrity before marking a backup successful",
        "Record backup metadata",
        "Handle locked database conditions",
        "Handle interrupted operations",
        "Use atomic file creation where practical",
        "Keep backup files outside public web directories",
        "Restrict file access to authorized users",
        "Prevent path traversal",
        "Never expose server filesystem paths unnecessarily",
        "Do not delete the live database during backup cleanup"
      ],
      "metadata": [
        "Backup ID", "Filename", "Created timestamp", "File size",
        "Database identifier", "Backup type", "Integrity verification status",
        "Backup status", "Optional description", "Checksum"
      ]
    },
    "backup_creation_flow": [
      "User selects Create Backup",
      "Show a clear backup configuration dialog",
      "Validate user permissions",
      "Check database availability",
      "Create a consistent SQLite snapshot",
      "Calculate file size and checksum",
      "Run integrity verification",
      "Save backup metadata",
      "Display final result",
      "Refresh backup history"
    ],
    "restore_workflow": {
      "requirements": [
        "Show detailed restore preview",
        "Identify target database",
        "Check backup integrity",
        "Check compatibility",
        "Require explicit confirmation",
        "Create a safety backup of the current database first",
        "Use an atomic or otherwise recoverable replacement process",
        "Prevent concurrent writes during the critical restore stage",
        "Verify the restored database",
        "Provide rollback handling when possible",
        "Record the restore operation in the audit log"
      ],
      "warning": "A restore can replace current database contents. Never execute it from a single accidental click."
    },
    "backup_settings": {
      "options": [
        "Backup naming pattern", "Backup prefix", "Backup destination configuration",
        "Retention policy", "Maximum backup count", "Scheduled backup frequency",
        "Automatic integrity verification", "Storage usage alerts",
        "Backup completion notifications", "Automatic cleanup of expired backups"
      ],
      "requirements": [
        "Validate all settings",
        "Show the effect of retention settings",
        "Never automatically delete the active database",
        "Never delete the only known-good recovery point",
        "Provide a preview before applying destructive retention changes"
      ]
    },
    "backup_ui_components": [
      "Backup overview cards", "Create backup primary action",
      "Backup history table", "Backup status badges", "Backup detail drawer",
      "Creation progress indicator", "Verification result panel",
      "Restore confirmation dialog", "Backup settings page",
      "Storage usage visualization", "Empty state", "Error state", "Loading skeleton"
    ]
  },
  "design_system_and_interactions": {
    "components": [
      "Reusable cards", "Consistent buttons", "Search inputs", "Dropdown menus",
      "Confirmation dialogs", "Data tables", "Tabs", "Status indicators",
      "Tooltips", "Toast notifications", "Side drawers", "Charts",
      "Empty states", "Loading skeletons"
    ],
    "motion": [
      "Subtle page transitions", "Button hover feedback", "Smooth sidebar collapse",
      "Dropdown transitions", "Non-distracting loading animations",
      "Respect reduced-motion preferences"
    ],
    "responsive_design": ["Desktop", "Laptop", "Tablet", "Mobile"],
    "accessibility": [
      "Keyboard navigation", "Visible focus indicators", "Accessible labels",
      "Readable contrast", "Clear error messages", "Screen-reader-friendly controls"
    ]
  },
  "engineering_requirements": {
    "frontend": "Inspect and retain the existing framework unless there is a clear technical reason to change it.",
    "backend": "Preserve existing APIs and services wherever possible.",
    "database": "Use SQLite for the requested backup workflow without silently replacing the existing primary database.",
    "architecture": [
      "Separate UI components from business logic",
      "Use reusable design tokens",
      "Centralize API error handling",
      "Validate all user inputs",
      "Implement permission checks server-side",
      "Add audit records for sensitive operations",
      "Use safe asynchronous backup jobs",
      "Handle duplicate and concurrent operations",
      "Add appropriate tests"
    ],
    "security": [
      "Never expose database credentials",
      "Never expose secret environment variables",
      "Validate all file operations",
      "Prevent unauthorized backup downloads",
      "Prevent unauthorized restores",
      "Use least-privilege access",
      "Protect sensitive API endpoints",
      "Keep backups outside public static directories"
    ],
    "performance": [
      "Avoid unnecessary full-page reloads",
      "Use pagination for large backup histories",
      "Avoid expensive dashboard requests on every render",
      "Use appropriate caching",
      "Keep animations lightweight",
      "Provide clear progress for long-running operations"
    ]
  },
  "production_excellence_directive": {
    "objective": "Deliver a complete, production-ready NEBULA platform rather than a visual-only redesign.",
    "implementation_standards": [
      "Every visible button must perform its intended action.",
      "Every dashboard metric must be connected to real backend data.",
      "Every form must have validation and meaningful error feedback.",
      "Every interactive component must have working loading, success and failure states.",
      "Every API integration must handle timeouts and unavailable services.",
      "Every sensitive operation must enforce server-side authorization.",
      "Every database operation must handle failures safely.",
      "Every backup must be independently verifiable.",
      "Every restore must have a documented recovery strategy.",
      "Every major feature must include appropriate automated tests."
    ],
    "unsupported_capabilities": {
      "instruction": "If a database provider or external service does not support a requested operation, do not simulate it.",
      "required_behavior": [
        "Identify the unsupported capability",
        "Explain the technical limitation",
        "Display the feature as unavailable or unsupported",
        "Offer a compatible alternative where practical",
        "Never report a successful operation that did not occur"
      ]
    },
    "architecture_protection": [
      "Do not replace existing production databases unnecessarily",
      "Do not introduce SQLite as a replacement for an existing primary database",
      "Keep backup management separate from primary database management",
      "Preserve existing API contracts",
      "Use migrations that can be safely rolled back",
      "Avoid introducing duplicate monitoring, logging or backup services"
    ],
    "completion_gate": {
      "build_success": true,
      "critical_tests_pass": true,
      "existing_features_regression_checked": true,
      "security_review_completed": true,
      "mobile_review_completed": true,
      "backend_integration_verified": true,
      "no_fake_functionality": true,
      "incomplete_items_must_be_reported": true
    }
  },
  "implementation_phases": [
    {
      "phase": 1,
      "name": "Repository Audit",
      "tasks": [
        "Inspect the complete project",
        "Map existing dashboard routes",
        "Inspect ping command implementation",
        "Inspect SQLite usage and backup logic",
        "Identify existing APIs and permissions",
        "Prepare a migration-safe implementation plan"
      ]
    },
    {
      "phase": 2,
      "name": "Design System",
      "tasks": [
        "Create global design tokens",
        "Build reusable UI components",
        "Implement responsive navigation",
        "Establish typography and spacing"
      ]
    },
    {
      "phase": 3,
      "name": "Dashboard Rebuild",
      "tasks": [
        "Rebuild dashboard layout",
        "Implement overview",
        "Redesign database management",
        "Redesign provider management",
        "Redesign security and monitoring"
      ]
    },
    {
      "phase": 4,
      "name": "Discord Ping Menu",
      "tasks": [
        "Redesign ping response",
        "Implement interactive command center",
        "Connect real status data",
        "Implement permission and error handling"
      ]
    },
    {
      "phase": 5,
      "name": "SQLite Backup Center",
      "tasks": [
        "Audit SQLite backup implementation",
        "Implement reliable snapshot creation",
        "Build backup history and details",
        "Implement integrity verification",
        "Implement safe restore workflow",
        "Implement retention and settings"
      ]
    },
    {
      "phase": 6,
      "name": "Quality Assurance",
      "tasks": [
        "Test every dashboard route",
        "Test Discord interactions",
        "Test backup creation",
        "Test backup verification",
        "Test restore and rollback behavior",
        "Test authorization",
        "Test mobile responsiveness",
        "Test loading and failure states",
        "Run regression tests"
      ]
    }
  ],
  "final_acceptance_criteria": [
    "The dashboard has a genuinely new and consistent design.",
    "The Discord ping popup feels like a miniature NEBULA command center.",
    "The SQLite backup panel is completely redesigned.",
    "Backup creation produces valid, verifiable SQLite backups.",
    "Restore operations include safety checks and recovery handling.",
    "All displayed system data comes from real sources.",
    "Existing working functionality remains intact.",
    "No duplicate services or unnecessary databases are introduced.",
    "Sensitive operations are protected by server-side permissions.",
    "The complete experience works on desktop and mobile.",
    "The implementation builds successfully and passes relevant tests."
  ],
  "final_instruction": "Do not merely describe the redesign. Inspect the existing repository, implement the complete redesign, connect every feature to real backend functionality, test the result and provide a final report listing completed work, changed files, tests, known limitations and deployment steps. If a feature requires unsupported provider functionality, clearly document the limitation and never simulate success."
}
```

## FINAL EXECUTION DIRECTIVE

Operate as the primary autonomous software engineering partner for
NEBULA.

Take responsibility for: - Complete frontend and UI/UX redesign. -
Backend engineering and architecture. - Database integrations. - SQLite
backup and recovery. - Discord bot interface and interactions. -
Security and access control. - Performance and scalability. - Testing
and debugging. - Deployment readiness.

Inspect first. Plan second. Implement third. Test everything. Deliver
working software.

Do not stop at planning, mockups or recommendations. Complete the actual
repository implementation while protecting existing working
functionality.
