# Cevoryn Dating — Product Foundation

**Status:** Initial implementation branch; not production-ready.

## Product direction
Cevoryn is being repositioned from the Romance story product to a real-world dating and companionship platform for adults. The product should prioritize respectful introductions, meaningful conversation, privacy, and user safety. It is not an explicit-content product.

## MVP scope
1. Account onboarding and age eligibility.
2. Dating profile: display name, age/date-of-birth handling, location at coarse granularity, biography, interests, photos, and optional relationship intent.
3. Discovery preferences and profile browsing.
4. Like / mutual match workflow.
5. Private one-to-one messaging between matched users.
6. Block, report, moderation queue, and account deletion/export.
7. Privacy controls and clear consent for profile visibility.
8. Subscription/paywall only after the core experience and demand are validated.

## Product principles
- Never require a person to disclose whether they are widowed, divorced, or previously married.
- Do not expose exact home location; use coarse location for discovery.
- Do not allow messaging before a mutual match in the MVP.
- Provide block and report controls wherever users interact.
- Build abuse prevention, rate limits, moderation, and account deletion alongside the core features, not as later polish.
- Keep the existing Cevoryn organization/B2B data model isolated and unchanged.

## Technical boundaries
- Build Dating as a separate user-scoped domain. Do not repurpose the existing organization-scoped Conversation/Message models.
- Do not reuse RomancePlayer, story sessions, story characters, story subscriptions, or story content models as dating entities.
- Use additive Prisma migrations for new Dating tables. Never replace the Prisma schema wholesale.
- Preserve shared authentication, infrastructure, CI, observability, and B2B billing paths unless a reviewed dependency proves a change is required.
- Keep all work on `dating-rebuild`; do not merge to `main` without review and passing checks.

## Initial data model (design target)
- DatingProfile: one profile per eligible authenticated user; visibility and moderation state included.
- DatingPhoto: user-owned photo metadata and moderation state; files remain in private object storage.
- DatingPreference: age range, distance range, and discovery filters.
- DatingLike: directed like with uniqueness and abuse/rate-limit protections.
- DatingMatch: created only for reciprocal likes; unique unordered user pair.
- DatingMessage: belongs to a match; sender must be a participant; immutable creation timestamp.
- DatingBlock: directed block; enforced in discovery, matching, and messaging.
- DatingReport: reporter, reported user, reason, evidence references, and moderation status.
- DatingSubscription: separate from legacy Romance subscriptions and B2B organization subscriptions.

Exact fields, indexes, retention rules, and constraints must be finalized against the current schema and auth model before writing a migration.

## Removal of legacy Romance
Legacy Romance code, tables, records, storage objects, webhook routing, and billing mappings are **not deleted in this initial foundation commit**. Before removal:
1. Inventory every code, migration, webhook, storage, scheduled-job, and billing dependency.
2. Confirm the target database and environments.
3. Take and verify restorable database and storage backups.
4. Prepare a reviewed, reversible migration/decommission plan.
5. Remove application references first and verify B2B billing/auth flows.
6. Drop legacy tables and records only after backup verification and explicit production-environment confirmation.

The available GitHub connection does not provide direct access to the live Supabase database, so no production database data has been changed by this branch.

## Delivery sequence
1. Repository and dependency audit (including current main head).
2. Auth and Dating domain design.
3. Additive schema migration and tests.
4. Profile and photo onboarding.
5. Discovery and reciprocal matching.
6. Match-gated messaging.
7. Safety/moderation/privacy workflows.
8. Billing only after validation.
9. Staging verification, backup/restore drill, and production readiness review.

## Acceptance gates
- Prisma schema validation and migration checks pass.
- Type-check, lint, unit, integration, and E2E tests pass.
- Tests prove non-matches cannot message, blocks prevent all contact, and reports are persisted for moderation.
- Existing B2B organization workflows and billing remain unaffected.
- Data export/deletion covers all Dating user data.
- No production data deletion occurs as part of ordinary deploy migrations.
