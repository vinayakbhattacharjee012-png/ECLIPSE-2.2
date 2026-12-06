# Giveaway Engine 3.0

Code: `bot/src/modules/giveaways/`. Tests: `bot/tests/giveaway-engine.test.ts`.

| File | Role |
|---|---|
| model.ts | Types, status machine (`move()` rejects invalid transitions), limits |
| rules.ts | Requirements, ticket weights and their breakdown |
| winners.ts | Secure weighted draw without replacement, strict reroll exclusion, SHA-256 digest of the entry list (an audit aid, not proof of randomness) |
| repo.ts | Storage; `enter()` is synchronous, so concurrent clicks cannot double-enter or exceed the cap |
| validate.ts | Creation and edit validation per giveaway type |
| engine.ts | Lifecycle: one persisted `gwtick` job per giveaway, idempotent completion, claims, recovery on startup |
| migrate.ts | One-way migration from the legacy `giveaway` collection |
| stats.ts | Overview, analytics, leaderboard and CSV (formula-neutralised) |

Storage: `gw3` (giveaways), `gw3e:<id>` (entries), `gw3c:<id>` (claims), `gw3a:<id>` (audit trail), `gw3m` (message index), `cfg:gw3` (settings).

## Migration
At startup `migrateAll` copies every legacy record once. Old records are kept and only get a `migrated` marker. Legacy `gwend` and `gwclaim` jobs are removed and replaced by one new job, so old and new schedulers never both run. Cards that are already live keep working, because the old message id still resolves.

## Rollback
`git revert` the commit. Legacy records are untouched, but giveaways created only in 3.0 are invisible to the old code (`newOnly()` lists them).

## Not included yet
Dashboard control center, creation wizard, analytics page, and Figma, Canva and Adobe design work. `/giveaway start` is now `/giveaway create`. Redeploy and press Deploy in the dashboard so the new slash commands register.
