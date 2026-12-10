# NEBULA SECURITY 5.0
# AUTO MODERATION + ANTI-NUKE + COMPLETE SECURITY PANEL REDESIGN

## MASTER IMPLEMENTATION PROMPT

Act as NEBULA's principal security architect, Discord bot engineer, backend developer, database engineer and premium UI/UX designer.

Your mission is to implement a completely upgraded Auto Moderation 5.0 system, an advanced Anti-Nuke 5.0 protection engine and a complete redesign of every related dashboard panel.

Treat this as a major security infrastructure upgrade.

Do not simply add settings to existing panels. Rebuild the architecture, user experience, rule management, monitoring and protection workflows while preserving reliable existing functionality.

---

# PART 1 — AUTO MODERATION 5.0

## 1. Advanced Detection Engine

Build a modular, configurable detection engine with independent detection modules.

### Spam Protection
- Repeated message detection.
- Message flooding detection.
- Duplicate message detection.
- Rapid messaging detection.
- Repetitive character detection.
- Excessive punctuation.
- Excessive caps.
- Emoji spam.
- Repeated link spam.
- Configurable thresholds.
- Per-channel configuration.
- Per-role exemptions.

### Mention Protection
- Mass mention detection.
- Excessive user mentions.
- Excessive role mentions.
- Repeated mention abuse.
- Mention flooding.
- Configurable thresholds.
- Protected role exemptions.

### Link & Invite Protection
- Discord invite detection.
- Suspicious URL detection.
- URL shortener detection.
- Restricted domain detection.
- Trusted domain allowlist.
- Phishing intelligence integration.
- Suspicious redirect indicators.
- Configurable link policies.

### Advanced Content Protection
- Restricted words.
- Custom phrase detection.
- Unicode normalization.
- Character substitution detection.
- Context-aware content classification.
- Multilingual detection where supported.
- Configurable categories.
- Channel-specific policies.
- Custom responses.

### Advertisement Protection
- Unwanted advertisements.
- Repeated promotional messages.
- Invite advertisements.
- Excessive self-promotion.
- Configurable exemptions.

### Raid Protection
- Unusual join-rate detection.
- Suspicious account-age signals.
- Repeated join-and-leave patterns.
- Verification bypass indicators.
- Configurable thresholds.
- Staff alerts.
- Integration with existing verification systems.

### Suspicious Activity Protection
- Repeated rule violations.
- Abnormal messaging patterns.
- Repeated suspicious links.
- Repeated moderation evasion indicators.
- Configurable risk scoring.
- Human review recommendations.

Never automatically classify a member as malicious based on a single weak signal.

## 2. Intelligent Rule Builder

Create a visual, advanced moderation rule builder.

Allow administrators to:
- Create rules.
- Edit rules.
- Duplicate rules.
- Delete rules.
- Enable and disable rules.
- Configure priorities.
- Set conditions.
- Set thresholds.
- Configure action sequences.
- Add role exemptions.
- Add channel exemptions.
- Test rules.
- Inspect rule execution history.

Each rule should contain:
- Name.
- Description.
- Category.
- Trigger conditions.
- Priority.
- Actions.
- Exemptions.
- Status.
- Creation timestamp.
- Last triggered timestamp.

Include validation and conflict detection.

## 3. Advanced Moderation Actions

Support:
- Delete message.
- Warn member.
- Timeout member.
- Kick member.
- Ban member.
- Escalate to staff.
- Create moderation case.
- Notify moderators.
- Request human review.

Implement configurable escalation policies.

Avoid severe automatic penalties based only on uncertain AI predictions.

## 4. AI-Powered Moderation Assistant

Integrate the existing approved AI provider.

Capabilities:
- Context-aware content analysis.
- Spam classification.
- Harassment classification.
- Threat classification.
- Suspicious link assessment.
- Confidence scoring.
- Detection explanation.
- Suggested moderation action.
- Human review recommendation.

Requirements:
- AI must be optional.
- Core deterministic moderation must work without AI.
- Use configurable confidence thresholds.
- Provide safe fallback behavior.
- Protect sensitive content.
- Never bypass administrator permissions.
- Never fabricate explanations.

## 5. Advanced Moderation Management

Build:
- Allowlist manager.
- Restricted word manager.
- Trusted domain manager.
- Moderation case system.
- False-positive review center.
- Appeals system.
- Custom response manager.
- Moderation history.
- Moderation analytics.
- Staff review queue.

Maintain auditable moderation decisions.

---

# PART 2 — ANTI-NUKE 5.0

Build a dedicated, modular Anti-Nuke protection engine.

Its purpose is to detect and respond to unauthorized or suspicious administrative changes that could damage a Discord server.

## 6. Administrative Activity Monitoring

Monitor relevant Discord audit-log events and administrative actions.

Categories:
- Channel changes.
- Role changes.
- Permission changes.
- Webhook changes.
- Server configuration changes.
- Ban and kick activity.
- Integration changes.
- Bot additions.
- Other supported high-impact administrative events.

Use only supported Discord Gateway events and audit-log information.

## 7. Intelligent Anomaly Detection

Detect:
- Unusual bursts of administrative activity.
- Unexpected permission changes.
- Unusual role modifications.
- Abnormal channel management activity.
- Unexpected webhook changes.
- Suspicious administrative behavior.
- Activity inconsistent with configured policies.

Use configurable thresholds and contextual signals.

Do not automatically punish administrators based on one isolated event.

## 8. Protected Administrator System

Build a protected-access management system.

Features:
- Trusted administrator list.
- Protected role list.
- Protected member list.
- Authorized bot list.
- Permission policies.
- Exemption management.
- Change history.
- Administrative access review.

Protection must not silently exempt an account from every security control.

## 9. Anti-Nuke Response Engine

Support configurable responses:

- Generate security incident.
- Send immediate staff alert.
- Record audit evidence.
- Restrict affected bot operations where supported.
- Remove unauthorized permissions where safe and authorized.
- Revoke affected access where permitted.
- Require human approval for high-impact responses.
- Escalate to emergency response workflow.

Implement safeguards against false positives and accidental lockouts.

Do not attempt unsupported actions or promise automatic recovery of deleted Discord resources.

## 10. Emergency Security Mode

Create a configurable emergency mode.

When authorized and supported, it can:
- Increase monitoring sensitivity.
- Require additional administrative approvals.
- Alert designated security staff.
- Temporarily restrict selected risky administrative operations.
- Display active incidents.
- Track recovery actions.

Include:
- Manual activation.
- Authorized activation policies.
- Visible emergency status.
- Audit history.
- Explicit deactivation.
- Recovery checklist.

Emergency mode must not disable essential bot functionality or permanently lock out legitimate administrators.

## 11. Security Incident Management

Create an incident management center.

Each incident should include:
- Incident ID.
- Event category.
- Responsible actor when reliably identified.
- Timestamp.
- Relevant audit-log reference.
- Detection reason.
- Confidence level.
- Actions taken.
- Review status.
- Moderator notes.
- Resolution history.

Support:
- Investigate.
- Acknowledge.
- Resolve.
- Escalate.
- Add notes.
- Review evidence.

Keep an immutable audit history for security-critical operations.

## 12. Anti-Nuke Reliability

Requirements:
- Handle Discord audit-log delays.
- Handle missing attribution.
- Handle event duplication.
- Respect API rate limits.
- Avoid race conditions.
- Avoid repeated automated responses.
- Maintain safe fallbacks.
- Handle unavailable permissions.
- Log all security decisions.

Never claim that an actor was identified when attribution is uncertain.

---

# PART 3 — COMPLETE SECURITY DASHBOARD REDESIGN

## 13. Security Command Center

Create a redesigned security overview with:

- Overall security status.
- Auto Moderation status.
- Anti-Nuke status.
- Active protection rules.
- Recent security incidents.
- Moderation activity.
- Pending reviews.
- Protected administrators.
- Emergency mode status.
- Recent configuration changes.

Include real-time updates where supported.

Use actual backend data.

## 14. Auto Moderation Panels

Completely redesign these individual panels:

1. Auto Moderation Overview.
2. Spam Protection.
3. Mention Protection.
4. Link Protection.
5. Invite Protection.
6. Restricted Words.
7. Advertisement Protection.
8. Caps & Emoji Protection.
9. Raid Protection.
10. Suspicious Activity.
11. AI Moderation.
12. Rule Builder.
13. Escalation Policies.
14. Allowlist Manager.
15. Moderation Cases.
16. False Positive Review.
17. Appeals Center.
18. Custom Responses.
19. Moderation Analytics.
20. Moderation Logs.
21. Moderation Settings.

## 15. Anti-Nuke Panels

Completely redesign:

1. Anti-Nuke Overview.
2. Protection Configuration.
3. Administrative Activity Monitor.
4. Channel Protection.
5. Role Protection.
6. Permission Protection.
7. Webhook Protection.
8. Bot Authorization.
9. Trusted Administrators.
10. Suspicious Activity Detection.
11. Response Policies.
12. Emergency Security Mode.
13. Security Incidents.
14. Incident Investigation.
15. Security Audit Logs.
16. Anti-Nuke Settings.

Every panel must have real functionality and backend integration.

---

# PART 4 — PREMIUM UI/UX DESIGN SYSTEM

## 16. Visual Identity

Use NEBULA's premium dark infrastructure identity.

Colors:
- Background: #080A12
- Main surface: #101421
- Secondary surface: #151B2B
- Elevated surface: #1B2233
- Borders: #252D40
- Primary: #8B5CF6
- Secondary: #6366F1
- Accent: #22D3EE
- Success: #22C55E
- Warning: #F59E0B
- Danger: #EF4444
- Main text: #F8FAFC
- Muted text: #A1AABD

Design requirements:
- Premium SaaS security dashboard.
- Clear information hierarchy.
- Modern typography.
- Elegant data tables.
- Refined status indicators.
- Beautiful charts.
- Subtle gradients.
- Restrained animations.
- Consistent icons.
- Responsive mobile design.

Avoid excessive cards, visual clutter and generic AI-generated styling.

## 17. Universal Security Components

Create reusable components for:
- Security status cards.
- Protection toggles.
- Rule configuration forms.
- Advanced selectors.
- Search and filtering.
- Incident tables.
- Evidence drawers.
- Confirmation dialogs.
- Activity timelines.
- Analytics charts.
- Notification banners.
- Loading states.
- Error states.
- Empty states.
- Progress indicators.

Ensure consistent design across every Auto Moderation and Anti-Nuke panel.

## 18. Dashboard Interaction Standards

Every interaction must work.

- Settings must persist.
- Toggles must reflect actual backend state.
- Forms must validate.
- Destructive actions require confirmation.
- Permission failures must be handled.
- API errors must display useful messages.
- Loading and saving states must be visible.
- Successful actions must be confirmed by the backend.

Support keyboard accessibility and reduced motion.

---

# PART 5 — ARCHITECTURE & IMPLEMENTATION

## 19. Repository Audit

Before changing code:
1. Inspect the complete repository.
2. Locate existing moderation services.
3. Locate existing Anti-Nuke services.
4. Inspect Discord event handlers.
5. Inspect audit-log processing.
6. Inspect database schemas.
7. Inspect frontend routes and components.
8. Inspect authentication and permissions.
9. Identify duplicated functionality.
10. Create a migration-safe implementation plan.

## 20. Backend Engineering

Create modular services for:

Auto Moderation:
- Detection engine.
- Rule evaluation.
- Moderation actions.
- Escalation engine.
- AI classification.
- Review queue.
- Case management.
- Analytics.
- Audit logging.

Anti-Nuke:
- Event monitoring.
- Audit-log correlation.
- Anomaly detection.
- Protected access management.
- Response engine.
- Emergency mode.
- Incident management.

Requirements:
- Reuse existing infrastructure.
- Avoid duplicate services.
- Use safe asynchronous processing.
- Prevent duplicate actions.
- Handle concurrency.
- Respect Discord API rate limits.
- Protect sensitive information.
- Maintain structured logs.
- Avoid blocking the bot event loop.

## 21. Testing

Run:
- Auto Moderation detection tests.
- Rule conflict tests.
- Escalation tests.
- AI fallback tests.
- False-positive tests.
- Anti-Nuke event detection tests.
- Audit-log attribution tests.
- Duplicate event tests.
- Permission tests.
- Emergency-mode tests.
- API integration tests.
- Dashboard interaction tests.
- Mobile responsiveness tests.
- Existing feature regression tests.

Use simulated events and controlled test servers. Do not test destructive actions against real communities.

---

# FINAL ACCEPTANCE CRITERIA

The upgrade is complete only when:

1. Auto Moderation 5.0 is implemented.
2. Its detection categories work.
3. The visual rule builder works.
4. AI moderation has safe fallbacks.
5. Moderation cases and appeals work.
6. Anti-Nuke 5.0 monitors supported administrative events.
7. Incident detection and investigation work.
8. Protected administrator management works.
9. Emergency mode has safeguards.
10. Every listed security panel is redesigned.
11. All settings connect to actual backend services.
12. Existing functionality is preserved.
13. Security and regression tests are executed.

# FINAL EXECUTION COMMAND

Implement NEBULA Security 5.0 as a complete product upgrade.

Work in controlled phases:
1. Repository and architecture audit.
2. Auto Moderation 5.0 implementation.
3. Anti-Nuke 5.0 implementation.
4. Backend and database integration.
5. Complete security dashboard redesign.
6. Testing and production validation.

Do not stop at plans or mockups.

Do not invent metrics, detection capabilities or successful tests.

Do not silently remove existing features.

Report all completed work, changed files, APIs, database changes, test results, limitations and deployment requirements.

**MISSION: Build NEBULA into a powerful, intelligent and dependable Discord security platform with next-generation Auto Moderation and Anti-Nuke protection.**
