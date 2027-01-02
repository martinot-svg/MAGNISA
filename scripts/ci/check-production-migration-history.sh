#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
MIGRATIONS_DIR="${MIGRATIONS_DIR:-$ROOT/supabase/migrations}"
ALLOWLIST="${ALLOWLIST:-$MIGRATIONS_DIR/production-pending-allowlist.txt}"
RECONCILIATION_FILE="${RECONCILIATION_FILE:-$MIGRATIONS_DIR/production-history-reconciliation.tsv}"
REPLAY_ONLY_FILE="${REPLAY_ONLY_FILE:-$MIGRATIONS_DIR/production-local-replay-only.txt}"
REVIEWED_PENDING_FILE="${REVIEWED_PENDING_FILE:-$MIGRATIONS_DIR/production-reviewed-pending.tsv}"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

LOCAL="$TMP_DIR/local.tsv"
REMOTE="$TMP_DIR/remote.tsv"
REMOTE_VERSIONS="$TMP_DIR/remote-versions.txt"
LOCAL_VERSIONS="$TMP_DIR/local-versions.txt"
LOCAL_ONLY="$TMP_DIR/local-only.txt"
REMOTE_ONLY="$TMP_DIR/remote-only.txt"
NAME_MISMATCH="$TMP_DIR/name-mismatch.txt"
DUPLICATE_LOCAL="$TMP_DIR/duplicate-local.txt"
DUPLICATE_REMOTE="$TMP_DIR/duplicate-remote.txt"
UNEXPECTED="$TMP_DIR/unexpected.txt"
OUT_OF_ORDER="$TMP_DIR/out-of-order.txt"
UNMAPPED="$TMP_DIR/unmapped.txt"
DIRECT_HASH_MISMATCH="$TMP_DIR/direct-hash-mismatch.txt"
USED_MAP="$TMP_DIR/used-map.txt"
ALLOW="$TMP_DIR/allow.txt"
REPLAY_ONLY="$TMP_DIR/replay-only.txt"

if [[ -n "${REMOTE_LEDGER_FILE:-}" ]]; then
  cp "$REMOTE_LEDGER_FILE" "$REMOTE"
else
  : "${SUPABASE_DB_URL:?SUPABASE_DB_URL is required for the read-only migration ledger check}"
  # Supabase stores the affected single-statement payloads with one leading
  # serialization comma. Strip exactly that character before hashing; the
  # normalized digest must match the complete local SQL file byte-for-byte.
  psql "$SUPABASE_DB_URL" -X -qAt -F '|' \
    -c "select version::text, name, encode(extensions.digest(convert_to(case when cardinality(statements)=1 and left(statements[1],1)=',' then substr(statements[1],2) else array_to_string(statements,E'\\\\n') end,'UTF8'),'sha256'::text),'hex') from supabase_migrations.schema_migrations order by version" > "$REMOTE"
fi

: > "$LOCAL"
if [[ -f "$REPLAY_ONLY_FILE" ]]; then
  awk 'NF && $1 !~ /^#/ {print $1}' "$REPLAY_ONLY_FILE" | sort -u > "$REPLAY_ONLY"
else
  : > "$REPLAY_ONLY"
fi
awk '$0 ~ /^[[:space:]]*#/ || $0 ~ /^[[:space:]]*$/ {next} $1 !~ /^[0-9]{14}$/ {print "Invalid local replay-only version at line " NR ": " $0; bad=1} END {exit bad}' "$REPLAY_ONLY_FILE" 2>/dev/null || {
  [[ -f "$REPLAY_ONLY_FILE" ]] && exit 1
}
if [[ -s "$REPLAY_ONLY" ]]; then
  awk 'NF && $1 !~ /^#/ {print $1}' "$REPLAY_ONLY_FILE" | sort | uniq -d > "$TMP_DIR/duplicate-replay-only"
  if [[ -s "$TMP_DIR/duplicate-replay-only" ]]; then
    echo "::error::Duplicate local replay-only versions:"
    cat "$TMP_DIR/duplicate-replay-only"
    exit 1
  fi
fi
LEGACY_COUNT=0
for file in "$MIGRATIONS_DIR"/*.sql; do
  [[ -f "$file" ]] || continue
  filename="${file##*/}"
  if [[ "$filename" =~ ^([0-9]{14})_(.+)\.sql$ ]]; then
    version="${BASH_REMATCH[1]}"
    if grep -Fxq "$version" "$REPLAY_ONLY"; then
      printf 'Local replay-only migration excluded from production ledger: %s\n' "$filename"
      continue
    fi
    printf '%s|%s|%s\n' "$version" "${BASH_REMATCH[2]}" "$filename" >> "$LOCAL"
  else
    LEGACY_COUNT=$((LEGACY_COUNT + 1))
    printf 'Historical non-versioned file excluded from direct deployment: %s\n' "$filename"
  fi
done
sort -t '|' -k1,1 -o "$LOCAL" "$LOCAL"

if [[ ! -s "$LOCAL" ]]; then
  echo "::error::No timestamped local migrations found"
  exit 1
fi

sort -t '|' -k1,1 -o "$REMOTE" "$REMOTE"
while IFS= read -r replay_version || [[ -n "${replay_version:-}" ]]; do
  [[ -n "$replay_version" ]] || continue
  if grep -Fxq "$replay_version" <(cut -d '|' -f1 "$REMOTE"); then
    echo "::error::Local replay-only version is already recorded in production: $replay_version"
    exit 1
  fi
done < "$REPLAY_ONLY"
awk -F '|' '(NF != 2 && NF != 3) || $1 !~ /^[0-9]{14}$/ || $2 == "" || (NF == 3 && $3 !~ /^[0-9a-f]{64}$/) {print "Invalid remote ledger row at line " NR ": " $0; bad=1} END {exit bad}' "$REMOTE"
cut -d '|' -f1 "$LOCAL" | sort > "$LOCAL_VERSIONS"
cut -d '|' -f1 "$REMOTE" | sort > "$REMOTE_VERSIONS"
cut -d '|' -f1 "$LOCAL" | uniq -d > "$DUPLICATE_LOCAL"
cut -d '|' -f1 "$REMOTE" | uniq -d > "$DUPLICATE_REMOTE"

if [[ -s "$DUPLICATE_LOCAL" ]]; then
  echo "::error::Duplicate local migration versions:"
  cat "$DUPLICATE_LOCAL"
  exit 1
fi
if [[ -s "$DUPLICATE_REMOTE" ]]; then
  echo "::error::Duplicate remote migration versions:"
  cat "$DUPLICATE_REMOTE"
  exit 1
fi

comm -23 "$LOCAL_VERSIONS" "$REMOTE_VERSIONS" > "$LOCAL_ONLY"
comm -13 "$LOCAL_VERSIONS" "$REMOTE_VERSIONS" > "$REMOTE_ONLY"
join -t '|' -1 1 -2 1 "$LOCAL" "$REMOTE" \
  | awk -F '|' '$2 != $4 {print $1 " local=" $2 " remote=" $4}' > "$NAME_MISMATCH"

if [[ -f "$ALLOWLIST" ]]; then
  awk 'NF && $1 !~ /^#/ {print $1}' "$ALLOWLIST" | sort -u > "$ALLOW"
else
  : > "$ALLOW"
fi
comm -12 "$REPLAY_ONLY" "$ALLOW" > "$TMP_DIR/replay-only-allowlist-overlap"
if [[ -s "$TMP_DIR/replay-only-allowlist-overlap" ]]; then
  echo "::error::Local replay-only migrations must never appear in the production pending allowlist:"
  cat "$TMP_DIR/replay-only-allowlist-overlap"
  exit 1
fi

: > "$UNMAPPED"
: > "$USED_MAP"
if [[ -f "$RECONCILIATION_FILE" ]]; then
  awk -F '|' '
    NF != 6 || $1 !~ /^[0-9]{14}$/ || $2 == "" || $3 == "" || $4 !~ /^(absorbed|renamed|recovered)$/ || $5 == "" || $6 !~ /^[0-9a-f]{64}$/ {
      if ($0 !~ /^[[:space:]]*#/ && $0 !~ /^[[:space:]]*$/) {
        print "Invalid reconciliation row at line " NR ": " $0
        bad=1
      }
    }
    END {exit bad}
  ' "$RECONCILIATION_FILE"
  awk -F '|' '$1 !~ /^[[:space:]]*#/ && NF {print $1}' "$RECONCILIATION_FILE" | sort | uniq -d > "$TMP_DIR/duplicate-map"
  if [[ -s "$TMP_DIR/duplicate-map" ]]; then
    echo "::error::Duplicate remote versions in reconciliation manifest:"
    cat "$TMP_DIR/duplicate-map"
    exit 1
  fi
fi

while IFS='|' read -r version remote_name local_file mapping_type evidence_ref expected_sha || [[ -n "${version:-}" ]]; do
  [[ -n "$version" && "$version" != \#* ]] || continue
  remote_row="$(awk -F '|' -v v="$version" '$1==v {print $2}' "$REMOTE")"
  remote_sha="$(awk -F '|' -v v="$version" '$1==v {print $3}' "$REMOTE")"
  if [[ -z "$remote_row" || "$remote_row" != "$remote_name" ]]; then
    echo "::error::Reconciliation manifest does not match the remote ledger for $version"
    exit 1
  fi
  if [[ "$local_file" != "$(basename "$local_file")" || "$local_file" != *.sql ]]; then
    echo "::error::Reconciliation source must be a SQL file directly under supabase/migrations: $local_file"
    exit 1
  fi
  local_path="$MIGRATIONS_DIR/$local_file"
  if [[ ! -f "$local_path" ]]; then
    echo "::error::Reconciliation source file is missing for $version: $local_file"
    exit 1
  fi
  actual_sha="$(sha256sum "$local_path" | awk '{print $1}')"
  if [[ "$actual_sha" != "$expected_sha" ]]; then
    echo "::error::Reconciliation source checksum mismatch for $version ($local_file)"
    exit 1
  fi
  if [[ -n "$remote_sha" && "$remote_sha" != "$expected_sha" ]]; then
    echo "::error::Reconciliation source does not match production SQL statements for $version ($local_file)"
    exit 1
  fi
  printf '%s\n' "$version" >> "$USED_MAP"
done < "$RECONCILIATION_FILE"

# When the remote ledger exposes its stored SQL statements, verify every direct
# version/name match byte-for-byte. Two-column fixtures remain supported.
: > "$DIRECT_HASH_MISMATCH"
while IFS='|' read -r version local_name local_file || [[ -n "${version:-}" ]]; do
  grep -Fxq "$version" "$USED_MAP" && continue
  remote_name="$(awk -F '|' -v v="$version" '$1==v {print $2}' "$REMOTE")"
  [[ "$remote_name" == "$local_name" ]] || continue
  remote_sha="$(awk -F '|' -v v="$version" '$1==v {print $3}' "$REMOTE")"
  [[ -n "$remote_sha" ]] || continue
  local_sha="$(sha256sum "$MIGRATIONS_DIR/$local_file" | awk '{print $1}')"
  if [[ "$local_sha" != "$remote_sha" ]]; then
    printf '%s local=%s remote_sha=%s local_sha=%s\n' "$version" "$local_file" "$remote_sha" "$local_sha" >> "$DIRECT_HASH_MISMATCH"
  fi
done < "$LOCAL"
if [[ -s "$DIRECT_HASH_MISMATCH" ]]; then
  echo "::error::Local SQL checksum differs from production for exact version/name matches:"
  cat "$DIRECT_HASH_MISMATCH"
  exit 1
fi

# A checksum-verified reconciliation source is already represented by a remote
# migration. Do not let db push re-run that local file under its different version.
: > "$TMP_DIR/mapped-local-files"
while IFS='|' read -r version remote_name local_file mapping_type evidence_ref expected_sha || [[ -n "${version:-}" ]]; do
  [[ -n "$version" && "$version" != \#* ]] || continue
  printf '%s\n' "$local_file" >> "$TMP_DIR/mapped-local-files"
done < "$RECONCILIATION_FILE"
awk -F '|' 'FILENAME==ARGV[1] {mapped[$1]=1; next} !($3 in mapped) {print $1}' \
  "$TMP_DIR/mapped-local-files" "$LOCAL" | sort > "$LOCAL_VERSIONS"
comm -23 "$LOCAL_VERSIONS" "$REMOTE_VERSIONS" > "$LOCAL_ONLY"
REMOTE_MAX_VERSION="$(tail -n 1 "$REMOTE_VERSIONS" 2>/dev/null || true)"

# A reviewed-pending record documents a migration whose source and dependencies
# were inspected, without granting permission to apply it. The production
# executor deliberately ignores this manifest and reads only the allowlist.
: > "$TMP_DIR/reviewed-pending-versions"
if [[ -f "$REVIEWED_PENDING_FILE" ]]; then
  awk -F '|' '
    NF != 4 || $1 !~ /^[0-9]{14}$/ || $2 !~ /^[0-9]{14}_[a-z0-9_]+\.sql$/ ||
    $3 !~ /^[0-9a-f]{40}$/ || $4 !~ /^https:\/\/[^|[:space:]]+$/ {
      if ($0 !~ /^[[:space:]]*#/ && $0 !~ /^[[:space:]]*$/) {
        print "Invalid reviewed-pending row at line " NR ": " $0
        bad=1
      }
    }
    END {exit bad}
  ' "$REVIEWED_PENDING_FILE" || exit 1
  awk -F '|' '$1 !~ /^[[:space:]]*#/ && NF {print $1}' "$REVIEWED_PENDING_FILE" | sort | uniq -d > "$TMP_DIR/duplicate-reviewed-pending"
  if [[ -s "$TMP_DIR/duplicate-reviewed-pending" ]]; then
    echo "::error::Duplicate reviewed-pending migration versions:"
    cat "$TMP_DIR/duplicate-reviewed-pending"
    exit 1
  fi
  while IFS='|' read -r reviewed_version reviewed_file reviewed_blob reviewed_evidence || [[ -n "${reviewed_version:-}" ]]; do
    [[ -n "$reviewed_version" && "$reviewed_version" != \#* ]] || continue
    if [[ "$reviewed_file" != "${reviewed_version}_"* ]]; then
      echo "::error::Reviewed-pending filename does not match version $reviewed_version: $reviewed_file"
      exit 1
    fi
    if ! grep -Fxq "$reviewed_version" "$LOCAL_ONLY"; then
      echo "::error::Reviewed-pending entry is not a pending local migration: $reviewed_version"
      exit 1
    fi
    if grep -Fxq "$reviewed_version" "$ALLOW"; then
      echo "::error::Reviewed-pending migration must not also be production-allowlisted: $reviewed_version"
      exit 1
    fi
    reviewed_path="$MIGRATIONS_DIR/$reviewed_file"
    if [[ ! -f "$reviewed_path" ]] || [[ "$(git hash-object "$reviewed_path")" != "$reviewed_blob" ]]; then
      echo "::error::Reviewed-pending source is missing or changed since review: $reviewed_file"
      exit 1
    fi
    printf '%s\n' "$reviewed_version" >> "$TMP_DIR/reviewed-pending-versions"
  done < "$REVIEWED_PENDING_FILE"
fi

: > "$UNEXPECTED"
: > "$OUT_OF_ORDER"
while IFS= read -r version || [[ -n "${version:-}" ]]; do
  [[ -n "$version" ]] || continue
  if [[ -n "$REMOTE_MAX_VERSION" && "$version" < "$REMOTE_MAX_VERSION" ]]; then
    printf '%s\n' "$version" >> "$OUT_OF_ORDER"
  fi
  if grep -Fxq "$version" "$ALLOW"; then
    continue
  fi
  if grep -Fxq "$version" "$TMP_DIR/reviewed-pending-versions"; then
    printf 'Reviewed but not approved for production: %s\n' "$version"
    continue
  fi
  printf '%s\n' "$version" >> "$UNEXPECTED"
done < "$LOCAL_ONLY"

: > "$TMP_DIR/name-mismatch-unmapped"
while read -r mismatch_version mismatch_detail || [[ -n "${mismatch_version:-}" ]]; do
  [[ -n "$mismatch_version" ]] || continue
  grep -Fxq "$mismatch_version" "$USED_MAP" || printf '%s %s\n' "$mismatch_version" "$mismatch_detail" >> "$TMP_DIR/name-mismatch-unmapped"
done < "$NAME_MISMATCH"
mv "$TMP_DIR/name-mismatch-unmapped" "$NAME_MISMATCH"

while IFS='|' read -r version remote_name remote_sha || [[ -n "${version:-}" ]]; do
  [[ -n "$version" ]] || continue
  local_row="$(awk -F '|' -v v="$version" '$1==v {print $2}' "$LOCAL")"
  if [[ -z "$local_row" || "$local_row" != "$remote_name" ]]; then
    grep -Fxq "$version" "$USED_MAP" || printf '%s remote=%s local=%s\n' "$version" "$remote_name" "${local_row:-ABSENT}" >> "$UNMAPPED"
  fi
done < "$REMOTE"

echo "Remote migration records: $(wc -l < "$REMOTE" | tr -d ' ')"
echo "Timestamped local SQL files: $(wc -l < "$LOCAL" | tr -d ' ')"
echo "Historical non-versioned SQL files (excluded from direct deployment): $LEGACY_COUNT"
echo "Local versions not recorded remotely: $(wc -l < "$LOCAL_ONLY" | tr -d ' ')"
echo "Allowlisted pending local versions: $(comm -12 "$LOCAL_ONLY" "$ALLOW" | wc -l | tr -d ' ')"
echo "Reviewed but not approved pending local versions: $(wc -l < "$TMP_DIR/reviewed-pending-versions" | tr -d ' ')"
echo "Unreviewed pending local versions: $(wc -l < "$UNEXPECTED" | tr -d ' ')"
echo "Out-of-order local versions older than the remote ledger head: $(wc -l < "$OUT_OF_ORDER" | tr -d ' ')"
echo "Remote versions without a verified local representation: $(wc -l < "$UNMAPPED" | tr -d ' ')"
echo "Same-version name mismatches: $(wc -l < "$NAME_MISMATCH" | tr -d ' ')"
echo "Verified reconciliation manifest entries: $(wc -l < "$USED_MAP" | tr -d ' ')"

if [[ -s "$UNEXPECTED" ]]; then
  echo "::error::Unreviewed local migrations would be applied to production:"
  while IFS= read -r version || [[ -n "${version:-}" ]]; do
    grep -F "$version|" "$LOCAL" || true
  done < "$UNEXPECTED"
fi
if [[ -s "$OUT_OF_ORDER" ]]; then
  echo "::error::Pending local migrations older than the latest remote version cannot be applied chronologically:"
  while IFS= read -r version || [[ -n "${version:-}" ]]; do
    grep -F "$version|" "$LOCAL" || true
  done < "$OUT_OF_ORDER"
  echo "::error::Create and validate a forward-only compatibility migration after the remote ledger head; do not apply historical files out of order."
fi
if [[ -s "$UNMAPPED" ]]; then
  echo "::error::Remote migration history is not represented by local SQL or a checksum-verified reconciliation entry:"
  cat "$UNMAPPED"
fi
if [[ -s "$NAME_MISMATCH" ]]; then
  echo "::error::Same-version migration name mismatches require an explicit verified reconciliation entry:"
  cat "$NAME_MISMATCH"
fi

if [[ -s "$UNEXPECTED" || -s "$OUT_OF_ORDER" || -s "$UNMAPPED" || -s "$NAME_MISMATCH" ]]; then
  echo "::error::Production migration history is not reconciled. APPLY is blocked."
  exit 1
fi

echo "Migration ledger preflight passed. Remote history is represented; reviewed-pending migrations remain excluded from the production allowlist."
