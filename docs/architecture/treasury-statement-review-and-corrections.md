

### Verified production schema findings (6 December 2026)
The live schema was inspected before designing persistence:
- `financial_bank_statement_lines` has normalized columns for dates, description, reference, amount, running balance and external ID, plus `raw_data jsonb`.
- It has no dedicated correction metadata, corrected-by or corrected-at columns.
- `financial_bank_statements` stores the original file path/hash and importer, but no extraction provenance fields.
- The current create RPC accepts JSON rows and persists normalized fields plus `raw_data`; existing audit events cover import, match, ignore and finalize operations.

Therefore, do not overload or replace `raw_data`: it must remain the immutable extracted/source payload. The implementation needs an additive, reviewed schema change for correction provenance (for example a dedicated `correction_metadata jsonb` column on statement lines, with before/after values, field names, reason and correction timestamp/user) and an audit event per corrected row or correction batch. Exact column shape and event payload must be finalized against the audit-event schema and retention policy before writing a migration. The create RPC must validate and persist the correction metadata atomically with the corrected normalized values.

The current production create RPC also contains a legacy assumption that the last line's running balance equals the closing balance. The merged CSV hardening work introduced support for both export orders, but production must not be treated as compliant until its additive migration is safely reconciled and applied. The review workspace must use the same authoritative arithmetic rules as the server RPC.

# Treasury Bank Statement Intelligence — review and correction workflow

## Objective

A user must be able to inspect, personalize and correct every uncertain extraction before a bank statement is committed to the reconciliation workflow. OCR/AI output is a proposal, never an authoritative financial record.

This workflow applies consistently to CSV, XLSX, text/scanned PDF, photos, camera captures and (later) Magnibox attachments. All sources converge on the existing bank-statement and reconciliation model; do not create a parallel ledger or reconciliation subsystem.

## User experience

### 1. Import and extraction
- The user selects a file, chooses an existing bank/Mobile Money account and confirms statement period, currency and opening/closing balances.
- Camera capture supports multiple pages, preview, rotate, crop, reorder and remove before extraction.
- The original file is preserved privately as immutable evidence, with a SHA-256 digest and source metadata.
- Extraction produces normalized rows and field-level provenance: source page, source region/cell where available, raw extracted value, normalized value, extraction method and confidence.
- Each field has its own confidence; a high-confidence date must not hide a low-confidence amount.

### 2. Mandatory review workspace before saving
Display a review table with editable fields:
- transaction date and value date;
- description / bank label;
- reference and external bank identifier;
- debit, credit and normalized signed amount;
- running balance.

The user can:
- edit a cell inline and see the original extracted value;
- accept or reject an AI suggestion;
- restore the extracted value;
- mark a row as a duplicate / not a bank movement, with a mandatory reason;
- add a missing row manually only when the user has the source evidence;
- correct account, period and statement metadata before commit;
- filter low-confidence, invalid, duplicate-suspected and manually changed rows;
- review totals, opening-to-closing balance reconciliation and row count live.

Do not force a user to correct every low-confidence field if it is genuinely not applicable; instead require explicit confirmation or a reason for unresolved mandatory fields. Do not silently replace uncertain values.

### 3. Confidence and validation
- Show confidence as a textual status (high / to verify / low) and a numeric score only where useful; never rely on color alone.
- Confidence is advisory, not proof of correctness.
- Validate dates, period boundaries, currency, precision, signs, debit/credit exclusivity, row shape, duplicate identifiers and arithmetic.
- Recalculate credit, debit, net movement and running balances after every edit.
- If a running balance exists, validate both chronological and reverse-chronological exports.
- If arithmetic does not balance, explain the exact difference and identify affected rows. The user may correct the data or explicitly save as an incomplete draft only if the domain model supports a non-final draft state; never bypass a financial integrity constraint.
- Potential duplicates are warnings requiring user review, not automatic deletion.

### 4. Explicit commit
Before commit, show a final summary: account, statement period, currency, opening/closing balances, credits, debits, net movement, rows accepted, rows excluded and rows requiring attention.
The primary action is “Enregistrer le relevé pour rapprochement”, not “Comptabiliser”.
No import or correction may create a receipt, payment, accounting entry or cash movement.
New bank-only operations remain unmatched proposals until a separately authorized financial workflow records them.

## Technical contract

### Immutable evidence and explicit overrides
- Keep the original upload immutable in private storage.
- The browser sends the original file plus a bounded correction payload; the server reparses the original file using the shared parser and independently validates every correction.
- Never trust browser-provided normalized rows, confidence scores, tenant IDs, permissions, source hashes or match decisions.
- Apply only an allowlist of editable fields. Enforce max row count, payload size, field lengths, strict dates, amount precision, period, account currency and arithmetic server-side.
- Each correction identifies the stable source line number / source row key, original extracted value, corrected value and optional reason.
- Reject stale or mismatched corrections when the original value no longer matches the server-side parse.
- Preserve original extracted values in raw evidence metadata; store normalized/corrected values separately where the schema supports it. Do not overwrite the source file.
- Record who changed what, when, before/after values, reason, import/source hash and extraction engine/version in an audit event.
- Do not put sensitive bank data in application logs.

### Persistence and security
- Reuse existing financial bank statement tables, existing RPCs and existing tenant RLS.
- Inspect the real schema and RPC signatures before any migration. Do not assume arbitrary JSON keys are persisted.
- Prefer a dedicated validated RPC for committing reviewed rows if the existing create RPC cannot persist correction provenance atomically.
- RPC checks tenant, permission, account scope, idempotency, duplicate statement hash and financial arithmetic.
- Only authorized treasury.reconcile users may commit or correct; view-only users may inspect.
- Use server-side authorization on every action. Do not expose service-role credentials to the browser.
- After a statement is finalized, corrections must use a separate audited correction/reopen workflow; never silently mutate finalized evidence or reconciliation history.

## Acceptance criteria
1. No AI/OCR extraction is committed without a user review/confirmation step, unless a separately approved organization policy later defines a narrowly scoped automation rule.
2. Every editable field can be corrected before commit on desktop and mobile.
3. Original extracted value and final value remain traceable.
4. Browser tampering cannot bypass server parsing, permissions, tenant scope or financial validation.
5. Amount/date/description/reference corrections recalculate totals and balance checks immediately.
6. Unresolved mandatory fields and arithmetic discrepancies block final commit with actionable explanations.
7. User can exclude a row only with a reason; exclusion is auditable and never deletes source evidence.
8. Import is idempotent and creates no cash movement, receipt, payment or accounting posting.
9. Accessibility: keyboard-operable grid/form, labels, focus, screen-reader announcements and status text not conveyed by color alone.
10. Tests cover edits, resets, rejected tampering, stale corrections, malformed values, low confidence, duplicates, mobile layout and authorization.

## Delivery sequence
1. Inspect and document current table columns, RPC payload contract, RLS and audit-event model.
2. Implement editable CSV review using the shared parser, without AI dependency.
3. Add server-side correction validation and atomic provenance persistence.
4. Add reusable review model for XLSX/PDF/OCR/camera sources.
5. Add confidence/provenance presentation when OCR/vision extraction is integrated.
6. Add post-finalization correction workflow only after domain/accounting review.