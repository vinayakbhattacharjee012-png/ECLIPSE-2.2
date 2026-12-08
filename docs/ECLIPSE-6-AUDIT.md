# ECLIPSE 6.0, Phase 1 audit

Read-only audit of the repository. It changes no code and no schema. Items marked "verify" are leads from search and need a closer check before anyone acts on them.

## 1. Architecture
- **Bot:** discord.js on Node. About 30k lines of tracked TypeScript and TSX, 61 modules, 387 command definitions, 78 dashboard routes. Entry points: `bot/src/index.ts`, `bot/src/runtime.ts`.
- **Dashboard:** React and Vite, served by `server.ts` and `dashboard-api.ts`. Discord OAuth sign-in. Session cookie is HttpOnly, SameSite=Lax. Non-GET requests need a CSRF header. Role checks go through `memberFor` and `canManage`.
- **Storage:** key-value store in `bot/src/storage/store.ts`. Uses `node:sqlite` locally and syncs to Supabase when configured. `supabase/schema.sql` defines seven tables with RLS enabled.
- **AI:** `bot/src/modules/ai.ts` calls an OpenAI-compatible endpoint from `AI_API_URL`, `AI_API_KEY`, `AI_MODEL`. `@google/genai` is installed but unused.
- **Deployment:** `Dockerfile` plus `deploy/` (Oracle/GCP and VPS scripts). No Cloud Run configuration found.

## 2. Working features
- 385 unit tests pass. `tsc` is clean.
- Guards: anti-nuke, anti-raid, panic lockdown, webhook and permission-change watches.
- Services: incidents, sentinel alerts, retry with circuit breaker (`core/resilience.ts`), single-instance lease, healer, SQLite backup module.
- Moderation cases, notes, evidence, appeals, warnings. Tickets with SLA and ratings.
- Giveaway engine 3.0, Auto Setup, approval queue, ticket workflow stages.

## 3. Weak or incomplete
- AI is not Gemini. The code calls a generic OpenAI-style endpoint.
- Hosting mismatch: the spec says Cloud Run, the repo targets Oracle/VPS.
- Vite production build renders blank in headless Chromium. Pre-existing. The esbuild bundle works.
- Auto Setup, approval queue and ticket stages are unit-tested only, not run live.

## 4. Security findings
- **Sessions live in memory** (`sessions` Map in `dashboard-api.ts`). Lost on restart; not shared between instances.
- **Guard state lives in memory:** anti-nuke sliding windows, undo stacks, anti-raid join counts, prune timers. A restart mid-attack resets detection to zero.
- **125 `as any` casts** across bot and dashboard. Zero `@ts-ignore`.
- **Secrets:** none found in tracked files. Key-shaped strings are fake fixtures in `bot/tests/sentinel.test.ts`.
- **Verify:** every dashboard write route checks both CSRF and role; RLS on the seven tables has no policies (so only the service role reaches them); `node:sqlite` stability (still experimental).

## 5. Duplicate or overlapping services (verify before merging)
- Protection overview: `security/controlcenter.ts`, `security/dashboard.ts`, `web/control.ts` `securityOverview`, `components/SecurityOverview.tsx`.
- Join gating: `security/raid.ts`, `joingate/`, `firewall/`, `verification/`.
- Moderation: `moderation.ts`, `casework/`, `modcenter/`, `warnings.ts`, `appeals/`. Cases split across `cases` and `casex`.
- Dashboard components: `components/OperatorPanel.tsx`, `panels/TenPanelSuite.tsx`, `Dashboard.tsx`.
- Giveaways: legacy module (`LegacyGw`) and the 3.0 engine both still exist.

## 6. Recommended improvements, in order
1. Move sessions and guard counters out of process memory.
2. Keep one dashboard overview; remove the others after verifying.
3. Real Gemini client behind the AI wrapper: timeouts, request budget, member-data redaction.
4. Replace the riskiest `as any` casts at the API boundary.
5. Integration tests for dashboard routes; migration test against a scratch Supabase project.

## 7. Migration risks
- Moving guard state to a remote store adds a round-trip on each join and guard check. Measure first.
- Changing session storage signs every dashboard user out once.
- Cloud Run: only one instance should hold the Discord connection.
- Schema changes need a tested rollback before they run.

## 8. Testing required
- API tests for every dashboard route: non-admin, non-member, missing CSRF.
- Permission tests for every moderation and security command.
- Restart tests for sessions, anti-nuke and approval requests.
- Migration tests on a scratch database with a tested rollback.
- Live test on a dedicated test server.

## Open decisions
1. Hosting: stay on Oracle/VPS, or move to Cloud Run.
2. AI: keep the OpenAI-compatible endpoint, or add the Gemini SDK.
3. Schema: whether new Supabase tables are allowed for sessions and guard counters.
