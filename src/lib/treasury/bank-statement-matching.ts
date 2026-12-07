export type MatchCandidateInput = {
  id: string;
  financial_account_id: string;
  transaction_date: string;
  amount: number;
  description?: string | null;
  reference?: string | null;
  magnisa_reference?: string | null;
};

export type RankedMatchCandidate = MatchCandidateInput & {
  score: number;
  reasons: string[];
};

function normalize(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tokenOverlap(left: string | null | undefined, right: string | null | undefined): number {
  const a = new Set(normalize(left).split(/\s+/).filter((token) => token.length > 2));
  const b = new Set(normalize(right).split(/\s+/).filter((token) => token.length > 2));
  if (!a.size || !b.size) return 0;
  const intersection = [...a].filter((token) => b.has(token)).length;
  return intersection / new Set([...a, ...b]).size;
}

/**
 * Rank only server-authorized candidates that already satisfy the exact
 * account/date/amount invariants enforced by the matching RPC. Ranking is
 * advisory; it never selects or matches a transaction automatically.
 */
export function rankBankStatementCandidates<T extends MatchCandidateInput>(
  line: { transaction_date: string; amount: number; description?: string | null; reference?: string | null; external_id?: string | null },
  candidates: T[],
  accountId: string,
): RankedMatchCandidate[] {
  return candidates
    .filter((candidate) =>
      candidate.financial_account_id === accountId &&
      candidate.transaction_date === line.transaction_date &&
      Number(candidate.amount) === Number(line.amount)
    )
    .map((candidate) => {
      let score = 60;
      const reasons = ["Compte, date et montant identiques"];
      const sourceReference = normalize(line.external_id || line.reference);
      const candidateReference = normalize(candidate.reference || candidate.magnisa_reference);
      if (sourceReference && candidateReference && sourceReference === candidateReference) {
        score += 35;
        reasons.push("Référence identique");
      } else if (sourceReference && candidateReference &&
        (sourceReference.includes(candidateReference) || candidateReference.includes(sourceReference))) {
        score += 10;
        reasons.push("Référence proche");
      }
      const similarity = tokenOverlap(line.description, candidate.description);
      if (similarity >= 0.5) {
        score += Math.round(similarity * 15);
        reasons.push("Libellé similaire");
      }
      return { ...candidate, score: Math.min(100, score), reasons };
    })
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}
