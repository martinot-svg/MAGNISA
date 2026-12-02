# MAGNISA Autonomous Intelligence — Technical Blueprint

## Objective

Move MAGNISA from user-triggered workflows to tenant-scoped, observable and policy-governed automation. The system must reduce repetitive work without allowing an AI model to bypass existing business permissions or commit irreversible actions without approval.

## Current production baseline (2026-12-02)

- Next.js 15 application on Vercel, Node.js 22.
- Supabase PostgreSQL is the operational data store.
- A durable `automation_jobs` queue exists with tenant scope, idempotency keys, leases, retries and dead-letter state.
- `/api/cron/automation-worker` is invoked every five minutes by a GitHub Actions workflow using a short-lived GitHub OIDC token.
- The worker currently supports `notification.create`, `task.create` and `email.send`.
- The queue migration currently permits six event types.
- Repository code search found no application call site for `enqueue_automation_job` on the current main revision. This is a critical integration gap: a worker can be healthy while no business events ever enter the queue.
- No central AI provider integration was found in the inspected package manifest or code search. AI must not be assumed active merely because the automation queue exists.

## Target architecture

1. **Event intake / transactional outbox**
   - Emit domain events from the same database transaction as the business change.
   - Use stable event IDs and organization IDs.
   - Enforce tenant ownership in database functions; never trust tenant IDs supplied by a model.
2. **Policy and rules engine**
   - Deterministic rules decide what may run, when, and for whom.
   - Policies are versioned, tenant-scoped, permission-aware and auditable.
   - Rules have explicit enabled state, limits, cooldowns and idempotency keys.
3. **Intelligence planner**
   - An LLM may classify, summarize, extract structured fields and propose plans.
   - Model output is untrusted input: validate with schemas, constrain tools, re-check authorization server-side and log model/provider/version.
   - The model cannot execute SQL, select arbitrary tenant IDs, or grant itself permissions.
4. **Execution workers**
   - Workers claim leased jobs, validate payloads and execute allowlisted actions.
   - Every action is tenant-scoped, idempotent where possible, bounded by retries and observable.
   - External side effects use provider idempotency keys where supported; ambiguous delivery outcomes must not be blindly retried.
5. **Approval and governance**
   - Reversible low-risk actions can run automatically within configured policies.
   - Financial postings, payments/transfers, payroll release, legal commitments, destructive actions, permission changes and external messages that bind the organization require explicit authorized approval.
   - Approval records bind to the exact action payload and expire; edits invalidate prior approval.
6. **Observability**
   - Track queued/running/retry/succeeded/dead/awaiting-approval counts, latency, attempts, provider errors and per-organization quotas.
   - Provide audit trails and operator controls for pause, replay and dead-letter review.

## Autonomy policy

| Risk | Default behavior |
| --- | --- |
| Read-only analysis, summaries, draft preparation | Automatic |
| Internal reminders, notifications, task creation | Automatic within tenant policy |
| Draft emails and documents | Automatic preparation; user review before external send |
| External email, invitations or customer-facing messages | Approval by an authorized member unless a narrowly scoped rule explicitly permits a template |
| Accounting journal posting, payments, payroll release, tax/social filings | Explicit authorized approval |
| Delete records, change roles/permissions, modify security settings | Explicit authorized approval; never model-authorized |

## Delivery phases

### Phase 1 — Reliability and safety foundation
- Make database-backed actions idempotent across worker retries.
- Add contract tests for idempotency and service-only worker access.
- Verify the deployed worker and queue configuration.
- Identify and close the missing event-enqueue integration.

### Phase 2 — Event-driven automation
- Define canonical domain event contracts.
- Add transactional event producers for invoicing, payments, CRM, inventory, HR/payroll and Magnibox.
- Add organization-level automation policies and schedules.
- Add a safe approval queue for actions requiring authorization.

### Phase 3 — Intelligence layer
- Select and configure an approved model provider (Vercel AI Gateway or another configured provider).
- Add structured extraction, classification, summarization and plan generation.
- Add evaluation fixtures, prompt-injection defenses, tenant isolation tests and per-organization usage budgets.
- Start with read-only and draft-producing tools; expand only after evaluations.

### Phase 4 — Product experience
- Add the MAGNISA assistant, automation center, approval inbox, execution history and per-organization controls.
- Add opt-in/opt-out and granular category preferences.
- Add clear explanations for each automated action.

### Phase 5 — Production hardening
- Load tests, retry/lease fault injection, tenant isolation tests, backup/restore tests and incident runbooks.
- Gradual rollout by organization with kill switch and measurable success criteria.

## First reliability change

The worker's `task.create` action previously inserted a new Orbit task on every retry. A worker can successfully insert the task and then lose its lease or fail to persist job completion; a retry would create a duplicate task.

The first implementation adds `orbit_action_tasks.automation_job_id`, a unique partial index, and an upsert keyed by the job ID. This makes task creation idempotent for retries without changing existing manually created tasks.

## Release gates

- Migration replay succeeds from an empty database.
- Automation contract SQL passes.
- TypeScript and unit tests pass.
- Worker integration test proves a retry creates exactly one task.
- Preview deployment is healthy.
- Production rollout occurs only after review and merge; secrets are never embedded in source code.
