#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
GUARD="$ROOT/scripts/ci/check-production-migration-history.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

fail() { echo "FAIL: $*" >&2; exit 1; }
run_guard() {
  MIGRATIONS_DIR="$1" \
  ALLOWLIST="$2" \
  RECONCILIATION_FILE="$3" \
  REMOTE_LEDGER_FILE="$4" \
  REPLAY_ONLY_FILE="${5:-$1/production-local-replay-only.txt}" \
  REVIEWED_PENDING_FILE="${6:-$1/production-reviewed-pending.tsv}" \
    bash "$GUARD"
}

# Exact match, one historical baseline file, and one explicitly allowlisted pending migration.
mkdir -p "$TMP/exact"
: > "$TMP/exact/0000_recovered_core_history.sql"
printf 'CREATE TABLE migration_fixture(id integer);\n' > "$TMP/exact/20261101000000_exact.sql"
: > "$TMP/exact/20261102000000_pending.sql"
exact_sha="$(sha256sum "$TMP/exact/20261101000000_exact.sql" | awk '{print $1}')"
printf '20261102000000\n' > "$TMP/allow"
printf '# remote_version|remote_name|local_file|mapping_type|evidence_ref|local_sha256\n' > "$TMP/map"
printf '20261101000000|exact\n' > "$TMP/remote"
run_guard "$TMP/exact" "$TMP/allow" "$TMP/map" "$TMP/remote" > "$TMP/exact.log" || fail "exact-match fixture should pass"
grep -q 'Migration ledger preflight passed' "$TMP/exact.log" || fail "success message missing"

# Production's statement ledger has a known one-character serialization prefix.
# The guard must request the normalized statement digest, not compare the prefixed bytes.
mkdir -p "$TMP/fake-bin"
cat > "$TMP/fake-bin/psql" <<'PSQL'
#!/usr/bin/env bash
query="$*"
if [[ "$query" == *"cardinality(statements)=1"* && "$query" == *"substr(statements[1],2)"* && "$query" == *"extensions.digest("* && "$query" == *"'sha256'::text"* ]]; then
  printf '20261101000000|exact|%s\n' "${EXPECTED_LOCAL_SHA:?}"
  exit 0
fi
echo "Expected checksum normalization query was not used" >&2
exit 2
PSQL
chmod +x "$TMP/fake-bin/psql"
EXPECTED_LOCAL_SHA="$exact_sha" SUPABASE_DB_URL=mock PATH="$TMP/fake-bin:$PATH" \
  MIGRATIONS_DIR="$TMP/exact" ALLOWLIST="$TMP/allow" \
  RECONCILIATION_FILE="$TMP/map" REPLAY_ONLY_FILE="$TMP/exact/production-local-replay-only.txt" \
  bash "$GUARD" > "$TMP/normalized-ledger.log" 2>&1 || { cat "$TMP/normalized-ledger.log"; fail "normalized production ledger checksum should pass"; }
grep -q 'Migration ledger preflight passed' "$TMP/normalized-ledger.log" || fail "normalized ledger success message missing"

# A direct version/name match must also match the production SQL statement hash.
mkdir -p "$TMP/direct-hash-mismatch"
printf 'CREATE TABLE migration_fixture(id integer);\n' > "$TMP/direct-hash-mismatch/20261101000000_exact.sql"
wrong_sha="$(printf 'different SQL\n' | sha256sum | awk '{print $1}')"
printf '20261101000000|exact|%s\n' "$wrong_sha" > "$TMP/direct-hash-mismatch-remote"
if run_guard "$TMP/direct-hash-mismatch" "$TMP/empty-allow" "$TMP/map" "$TMP/direct-hash-mismatch-remote" > "$TMP/direct-hash-mismatch.log" 2>&1; then
  fail "direct migration with a different production SQL hash unexpectedly passed"
fi
grep -q 'Local SQL checksum differs from production' "$TMP/direct-hash-mismatch.log" || fail "direct SQL hash mismatch reason missing"

# A remote-only version must fail closed without a provenance mapping.
printf '20261001000000|historic_remote\n20261101000000|exact\n' > "$TMP/remote-missing"
if run_guard "$TMP/exact" "$TMP/allow" "$TMP/map" "$TMP/remote-missing" > "$TMP/missing.log" 2>&1; then
  fail "remote-only history without mapping unexpectedly passed"
fi
grep -q 'without a verified local representation' "$TMP/missing.log" || fail "remote-only failure reason missing"

# A same-version rename passes only with an exact local checksum and evidence reference.
mkdir -p "$TMP/renamed"
printf 'CREATE TABLE migration_fixture(id integer);\n' > "$TMP/renamed/20261101000000_local_name.sql"
sha="$(sha256sum "$TMP/renamed/20261101000000_local_name.sql" | awk '{print $1}')"
printf '# remote_version|remote_name|local_file|mapping_type|evidence_ref|local_sha256\n20261101000000|remote_name|20261101000000_local_name.sql|renamed|https://github.com/example/repo/commit/abc123|%s\n' "$sha" > "$TMP/renamed-map"
printf '20261101000000|remote_name\n' > "$TMP/renamed-remote"
: > "$TMP/empty-allow"
run_guard "$TMP/renamed" "$TMP/empty-allow" "$TMP/renamed-map" "$TMP/renamed-remote" > "$TMP/renamed.log" 2>&1 || { cat "$TMP/renamed.log"; fail "checksum-verified rename fixture should pass"; }

# An explicit recovered source may preserve the production SQL while a local
# replay-only compatibility wrapper guards an absent historical prerequisite.
mkdir -p "$TMP/compat"
printf 'local replay compatibility\n' > "$TMP/compat/20261101000000_local_name.sql"
printf 'CREATE TABLE migration_fixture(id integer);\n' > "$TMP/compat/archive_original.sql"
compat_sha="$(sha256sum "$TMP/compat/archive_original.sql" | awk '{print $1}')"
printf '# remote_version|remote_name|local_file|mapping_type|evidence_ref|local_sha256\n20261101000000|remote_name|archive_original.sql|recovered|archived production SQL|%s\n' "$compat_sha" > "$TMP/compat-map"
printf '20261101000000|remote_name|%s\n' "$compat_sha" > "$TMP/compat-remote"
run_guard "$TMP/compat" "$TMP/empty-allow" "$TMP/compat-map" "$TMP/compat-remote" > "$TMP/compat.log" 2>&1 || { cat "$TMP/compat.log"; fail "verified replay compatibility mapping should pass"; }

# A checksum mismatch must fail closed.
sed 's/[0-9a-f]\{64\}$/0000000000000000000000000000000000000000000000000000000000000000/' "$TMP/renamed-map" > "$TMP/bad-map"
if run_guard "$TMP/renamed" "$TMP/empty-allow" "$TMP/bad-map" "$TMP/renamed-remote" > "$TMP/checksum.log" 2>&1; then
  fail "bad checksum unexpectedly passed"
fi
grep -q 'checksum mismatch' "$TMP/checksum.log" || fail "checksum failure reason missing"



# An empty reconciliation manifest must not silently discard the first local migration.
mkdir -p "$TMP/empty-map"
: > "$TMP/empty-map/20261103000000_unapproved.sql"
printf '# remote_version|remote_name|local_file|mapping_type|evidence_ref|local_sha256\n' > "$TMP/empty-map-manifest"
printf '20261101000000|exact\n' > "$TMP/empty-map-remote"
if run_guard "$TMP/empty-map" "$TMP/empty-allow" "$TMP/empty-map-manifest" "$TMP/empty-map-remote" > "$TMP/empty-map.log" 2>&1; then
  fail "empty reconciliation manifest unexpectedly hid a pending migration"
fi
grep -q 'Unreviewed pending local versions: 1' "$TMP/empty-map.log" || fail "empty manifest pending migration was not detected"

# Reviewed-but-not-approved migrations satisfy history review without entering
# the production allowlist. The manifest is bound to the exact Git blob SHA-1.
mkdir -p "$TMP/reviewed-pending"
: > "$TMP/reviewed-pending/20261102000000_remote_head.sql"
printf 'CREATE TABLE reviewed_fixture(id integer);\n' > "$TMP/reviewed-pending/20261103000000_reviewed.sql"
reviewed_blob="$(git hash-object "$TMP/reviewed-pending/20261103000000_reviewed.sql")"
printf '# version|local_file|git_blob_sha1|review_evidence\n20261103000000|20261103000000_reviewed.sql|%s|https://github.com/example/repo/pull/1#issuecomment-123\n' "$reviewed_blob" > "$TMP/reviewed-pending-manifest"
printf '20261102000000|remote_head\n' > "$TMP/reviewed-pending-remote"
run_guard "$TMP/reviewed-pending" "$TMP/empty-allow" "$TMP/empty-map-manifest" "$TMP/reviewed-pending-remote" "$TMP/replay-only-versions" "$TMP/reviewed-pending-manifest" > "$TMP/reviewed-pending.log" || { cat "$TMP/reviewed-pending.log"; fail "reviewed pending migration should pass history preflight without approval"; }
grep -q 'Reviewed but not approved for production: 20261103000000' "$TMP/reviewed-pending.log" || fail "reviewed pending migration was not clearly classified"
grep -q 'Reviewed but not approved pending local versions: 1' "$TMP/reviewed-pending.log" || fail "reviewed pending count missing"
grep -q 'Unreviewed pending local versions: 0' "$TMP/reviewed-pending.log" || fail "reviewed pending migration was still treated as unreviewed"

# A reviewed record is invalidated if the migration source changes after review.
awk -F'|' 'BEGIN { OFS="|" } /^#/ { print; next } { $3="0000000000000000000000000000000000000000"; print }' "$TMP/reviewed-pending-manifest" > "$TMP/reviewed-pending-bad-manifest"
if run_guard "$TMP/reviewed-pending" "$TMP/empty-allow" "$TMP/empty-map-manifest" "$TMP/reviewed-pending-remote" "$TMP/replay-only-versions" "$TMP/reviewed-pending-bad-manifest" > "$TMP/reviewed-pending-bad.log" 2>&1; then
  fail "reviewed migration with a changed Git blob checksum unexpectedly passed"
fi
grep -q 'source is missing or changed since review' "$TMP/reviewed-pending-bad.log" || fail "reviewed source checksum failure reason missing"

# A reviewed-but-not-approved migration must never also appear in the production allowlist.
printf '20261103000000\n' > "$TMP/reviewed-pending-overlap-allow"
if run_guard "$TMP/reviewed-pending" "$TMP/reviewed-pending-overlap-allow" "$TMP/empty-map-manifest" "$TMP/reviewed-pending-remote" "$TMP/replay-only-versions" "$TMP/reviewed-pending-manifest" > "$TMP/reviewed-pending-overlap.log" 2>&1; then
  fail "reviewed-but-not-approved migration unexpectedly overlapped the production allowlist"
fi
grep -q 'must not also be production-allowlisted' "$TMP/reviewed-pending-overlap.log" || fail "reviewed/approved overlap failure reason missing"

# The production executor must ignore the review manifest and execute only
# versions present in the separate approval allowlist.
mkdir -p "$TMP/reviewed-apply/scripts/ci" "$TMP/reviewed-apply/supabase/migrations" "$TMP/reviewed-apply-bin"
cp "$ROOT/scripts/ci/apply-production-allowlist.sh" "$TMP/reviewed-apply/scripts/ci/apply-production-allowlist.sh"
printf 'CREATE TABLE reviewed_fixture(id integer);\n' > "$TMP/reviewed-apply/supabase/migrations/20261103000000_reviewed.sql"
printf 'CREATE TABLE approved_fixture(id integer);\n' > "$TMP/reviewed-apply/supabase/migrations/20261104000000_approved.sql"
printf '20261104000000\n' > "$TMP/reviewed-apply/supabase/migrations/production-pending-allowlist.txt"
printf '# version|local_file|git_blob_sha1|review_evidence\n20261103000000|20261103000000_reviewed.sql|%s|https://github.com/example/repo/pull/1#issuecomment-123\n' "$(git hash-object "$TMP/reviewed-apply/supabase/migrations/20261103000000_reviewed.sql")" > "$TMP/reviewed-apply/supabase/migrations/production-reviewed-pending.tsv"
cat > "$TMP/reviewed-apply-bin/psql" <<'PSQL'
#!/usr/bin/env bash
case "$*" in
  *"max(version)"*) printf '20261102000000\n' ;;
  *"where version = '20261104000000'"*) : ;;
  *) echo "Unexpected psql invocation: $*" >&2; exit 2 ;;
esac
PSQL
chmod +x "$TMP/reviewed-apply-bin/psql"
SUPABASE_DB_URL=mock PATH="$TMP/reviewed-apply-bin:$PATH" bash "$TMP/reviewed-apply/scripts/ci/apply-production-allowlist.sh" dry-run > "$TMP/reviewed-apply.log" 2>&1 || { cat "$TMP/reviewed-apply.log"; fail "approved allowlist dry-run failed"; }
grep -q 'Pending approved migration: 20261104000000 approved.sql' "$TMP/reviewed-apply.log" || { cat "$TMP/reviewed-apply.log" >&2; fail "approved migration was not included in dry-run"; }
if grep -q '20261103000000' "$TMP/reviewed-apply.log"; then
  fail "reviewed-but-not-approved migration leaked into the production executor"
fi

# A renamed local SQL file that represents an already-applied remote migration
# must not be treated as pending and re-executed by db push.
mkdir -p "$TMP/mapped-source"
printf 'CREATE TABLE migration_fixture(id integer);\n' > "$TMP/mapped-source/20261102000000_local_name.sql"
mapped_sha="$(sha256sum "$TMP/mapped-source/20261102000000_local_name.sql" | awk '{print $1}')"
printf '# remote_version|remote_name|local_file|mapping_type|evidence_ref|local_sha256\n20261101000000|remote_name|20261102000000_local_name.sql|renamed|https://github.com/example/repo/commit/def456|%s\n' "$mapped_sha" > "$TMP/mapped-source-map"
printf '20261101000000|remote_name\n' > "$TMP/mapped-source-remote"
run_guard "$TMP/mapped-source" "$TMP/empty-allow" "$TMP/mapped-source-map" "$TMP/mapped-source-remote" > "$TMP/mapped-source.log" 2>&1 || { cat "$TMP/mapped-source.log"; fail "mapped local-only migration must not be re-executed"; }
grep -q 'Local versions not recorded remotely: 0' "$TMP/mapped-source.log" || fail "mapped source still counted as pending"

# Local replay-only migrations are applied after their prerequisite schema exists,
# but must be excluded from production reconciliation and deployment.
mkdir -p "$TMP/replay-only"
: > "$TMP/replay-only/20261101000000_local_bootstrap.sql"
: > "$TMP/replay-only/20261102000000_remote_head.sql"
printf '# local replay-only versions\n20261101000000\n' > "$TMP/replay-only-versions"
: > "$TMP/empty-allow"
printf '20261102000000|remote_head\n' > "$TMP/replay-only-remote"
run_guard "$TMP/replay-only" "$TMP/empty-allow" "$TMP/empty-map-manifest" "$TMP/replay-only-remote" "$TMP/replay-only-versions" > "$TMP/replay-only.log" || { cat "$TMP/replay-only.log"; fail "local replay-only migration should be excluded from production reconciliation"; }
grep -q 'Local replay-only migration excluded from production ledger' "$TMP/replay-only.log" || fail "replay-only exclusion was not reported"

# NEXUS is intentionally local-replay-only until its production migration is
# independently verified and explicitly approved; never fabricate a ledger map.
grep -qx '20261201090000' "$ROOT/supabase/migrations/production-local-replay-only.txt" || fail "NEXUS migration is not protected as replay-only"
if grep -q '^20261201090000|' "$ROOT/supabase/migrations/production-history-reconciliation.tsv"; then
  fail "NEXUS must not be represented as applied in production without a verified remote ledger row"
fi

# A missing local migration older than the current remote head must fail even when allowlisted.
mkdir -p "$TMP/out-of-order"
: > "$TMP/out-of-order/20261101000000_older_pending.sql"
: > "$TMP/out-of-order/20261102000000_remote_head.sql"
printf '20261101000000\n' > "$TMP/out-of-order-allow"
printf '# remote_version|remote_name|local_file|mapping_type|evidence_ref|local_sha256\n' > "$TMP/out-of-order-map"
printf '20261102000000|remote_head\n' > "$TMP/out-of-order-remote"
if run_guard "$TMP/out-of-order" "$TMP/out-of-order-allow" "$TMP/out-of-order-map" "$TMP/out-of-order-remote" > "$TMP/out-of-order.log" 2>&1; then
  fail "out-of-order local migration unexpectedly passed"
fi
grep -q 'older than the latest remote version' "$TMP/out-of-order.log" || fail "out-of-order failure reason missing"

# The production allowlist executor must independently refuse historical versions behind the remote head.
mkdir -p "$TMP/apply-root/scripts/ci" "$TMP/apply-root/supabase/migrations" "$TMP/fake-bin"
cp "$ROOT/scripts/ci/apply-production-allowlist.sh" "$TMP/apply-root/scripts/ci/apply-production-allowlist.sh"
: > "$TMP/apply-root/supabase/migrations/20261101000000_older_pending.sql"
printf '20261101000000\n' > "$TMP/apply-root/supabase/migrations/production-pending-allowlist.txt"
cat > "$TMP/fake-bin/psql" <<'PSQL'
#!/usr/bin/env bash
case "$*" in
  *"max(version)"*) printf '20261102000000\n' ;;
  *"where version = '20261101000000'"*) : ;;
  *) echo "Unexpected psql invocation: $*" >&2; exit 2 ;;
esac
PSQL
chmod +x "$TMP/fake-bin/psql"
if SUPABASE_DB_URL=mock PATH="$TMP/fake-bin:$PATH" bash "$TMP/apply-root/scripts/ci/apply-production-allowlist.sh" dry-run > "$TMP/apply-out-of-order.log" 2>&1; then
  fail "production allowlist executor accepted an out-of-order migration"
fi
grep -q 'Refusing out-of-order migration' "$TMP/apply-out-of-order.log" || { cat "$TMP/apply-out-of-order.log"; fail "production executor out-of-order guard reason missing"; }


# A local forward migration already represented by a checksum-verified remote
# reconciliation record must be skipped, not rejected as out-of-order or replayed.
mkdir -p "$TMP/apply-mapped/scripts/ci" "$TMP/apply-mapped/supabase/migrations" "$TMP/fake-mapped-bin"
cp "$ROOT/scripts/ci/apply-production-allowlist.sh" "$TMP/apply-mapped/scripts/ci/apply-production-allowlist.sh"
printf 'CREATE TABLE mapped_fixture(id integer);\n' > "$TMP/apply-mapped/supabase/migrations/20261101000000_forward.sql"
mapped_forward_sha="$(sha256sum "$TMP/apply-mapped/supabase/migrations/20261101000000_forward.sql" | awk '{print $1}')"
printf '20261101000000\n' > "$TMP/apply-mapped/supabase/migrations/production-pending-allowlist.txt"
printf '# remote_version|remote_name|local_file|mapping_type|evidence_ref|local_sha256\n20261102000000|remote_forward_name|20261101000000_forward.sql|renamed|fixture evidence|%s\n' "$mapped_forward_sha" > "$TMP/apply-mapped/supabase/migrations/production-history-reconciliation.tsv"
cat > "$TMP/fake-mapped-bin/psql" <<'PSQL'
#!/usr/bin/env bash
case "$*" in
  *"max(version)"*) printf '20261102000000\n' ;;
  *"where version = '20261102000000'"*)
    if [[ "$*" == *"cardinality(statements)"* && "$*" == *"extensions.digest("* && "$*" == *"'sha256'::text"* ]]; then
      printf '20261102000000|remote_forward_name|%s\n' "${EXPECTED_MAPPED_SHA:?}"
    else
      echo "Unexpected mapped ledger lookup: $*" >&2; exit 2
    fi
    ;;
  *) echo "Unexpected mapped psql invocation: $*" >&2; exit 2 ;;
esac
PSQL
chmod +x "$TMP/fake-mapped-bin/psql"
EXPECTED_MAPPED_SHA="$mapped_forward_sha" SUPABASE_DB_URL=mock PATH="$TMP/fake-mapped-bin:$PATH" bash "$TMP/apply-mapped/scripts/ci/apply-production-allowlist.sh" dry-run > "$TMP/apply-mapped.log" 2>&1 || { cat "$TMP/apply-mapped.log"; fail "verified reconciled forward migration should be skipped safely"; }
grep -q 'Already applied through verified production reconciliation' "$TMP/apply-mapped.log" || fail "reconciled forward migration was not skipped"
grep -q '0 approved migration(s) pending' "$TMP/apply-mapped.log" || fail "reconciled forward migration was incorrectly counted as pending"

# Production release automation must keep pushes read-only. Applying migrations
# requires an explicit workflow_dispatch APPLY after the exact commit's backup.
DEPLOY_WORKFLOW="$ROOT/.github/workflows/deploy-supabase-production.yml"
BACKUP_WORKFLOW="$ROOT/.github/workflows/backup-supabase-production.yml"
if grep -q '^  workflow_run:' "$DEPLOY_WORKFLOW"; then
  fail "production deploy workflow must not auto-apply after a backup workflow_run"
fi
grep -q "github.event_name == 'push' && github.ref == 'refs/heads/main'" "$DEPLOY_WORKFLOW" || fail "main pushes must run the read-only preflight"
grep -q "github.event_name == 'workflow_dispatch' && inputs.confirm_production == 'APPLY'" "$DEPLOY_WORKFLOW" || fail "production apply must require explicit manual APPLY"
grep -q 'github.event.workflow_run.head_sha' "$DEPLOY_WORKFLOW" || fail "workflow checkout fallback must preserve exact event commit when applicable"
grep -q 'Aucune sauvegarde vérifiée pour le commit exact' "$DEPLOY_WORKFLOW" || fail "manual apply must require an encrypted backup for the exact commit"
grep -q "github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' || github.event_name == 'push'" "$BACKUP_WORKFLOW" || fail "production backup is not restricted to weekly schedule, manual or migration-release push"
grep -q '^  schedule:' "$BACKUP_WORKFLOW" || fail "weekly production backup schedule is missing"
grep -q '17 2 \* \* 0' "$BACKUP_WORKFLOW" || fail "weekly production backup cron expression is missing"
# The historical P0 migration is retained for clean local replay only.
# Production must apply the reviewed forward-only replacement after the remote ledger head.
grep -qx '20261215130000' "$ROOT/supabase/migrations/production-local-replay-only.txt" || fail "Historical P0 migration is not protected as replay-only"
if grep -qx '20261215130000' "$ROOT/supabase/migrations/production-pending-allowlist.txt"; then
  fail "Historical P0 migration must never be approved for out-of-order production replay"
fi
grep -qx '20261219020000' "$ROOT/supabase/migrations/production-pending-allowlist.txt" || fail "P0 forward migration is not approved in the production allowlist"
test -f "$ROOT/supabase/migrations/20261215130000_p0_security_and_accounting_guards.sql" || fail "Historical P0 migration file is missing"
test -f "$ROOT/supabase/migrations/20261219020000_forward_security_nexus_magnibox_dashboard.sql" || fail "P0 forward migration file is missing"
grep -q 'magnisa-supabase-production-encrypted-backup' "$BACKUP_WORKFLOW" || fail "encrypted production backup artifact is missing"
grep -q 'pg_restore --list /backup/magnisa-production.dump' "$BACKUP_WORKFLOW" || fail "disposable restore does not build a pg_restore TOC"
grep -q "DEFAULT ACL" "$BACKUP_WORKFLOW" || fail "disposable restore does not filter provider-managed DEFAULT ACL entries"
grep -q 'DEFAULT_ACL_ENTRIES" -gt 0' "$BACKUP_WORKFLOW" || fail "disposable restore does not fail closed when DEFAULT ACL entries are not found"
grep -q -- '--use-list=/backup/restore.list' "$BACKUP_WORKFLOW" || fail "restore commands do not use the verified TOC list"


# The disposable backup restore must explicitly recreate pgcrypto in the
# production extensions schema and verify the exact digest signature used by
# migration-ledger checksum queries. A successful restore must not rely on
# provider extension metadata being present in the schema-filtered dump.
grep -q 'CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions' "$BACKUP_WORKFLOW" || fail "disposable restore does not install pgcrypto in extensions"
grep -q "to_regprocedure('extensions.digest(bytea,text)')" "$BACKUP_WORKFLOW" || fail "disposable restore does not verify the qualified pgcrypto digest signature"

# The legacy loan schedule bootstrap is a replay prerequisite, not a deployable
# production migration; the production preflight must exclude it explicitly.
grep -qx '20261031123421' "$ROOT/supabase/migrations/production-local-replay-only.txt" || fail "legacy loan schedule bootstrap is not classified as replay-only"

echo "Migration history guard fixtures passed."
