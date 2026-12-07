export type TreasuryCurrencyAccount = {
  balance: number | string | null;
  is_active: boolean;
  details?: { currency?: string | null } | null;
};

export function treasuryAccountCurrency(
  account: Pick<TreasuryCurrencyAccount, "details"> | null | undefined,
  organizationCurrency: string,
): string {
  return String(account?.details?.currency || organizationCurrency).trim().toUpperCase();
}

export function groupActiveTreasuryBalancesByCurrency(
  accounts: TreasuryCurrencyAccount[],
  organizationCurrency: string,
): Array<[string, number]> {
  const totals = new Map<string, number>();
  for (const account of accounts) {
    if (!account.is_active) continue;
    const currency = treasuryAccountCurrency(account, organizationCurrency);
    const balance = Number(account.balance ?? 0);
    if (!Number.isFinite(balance)) continue;
    totals.set(currency, (totals.get(currency) ?? 0) + balance);
  }
  return [...totals.entries()].sort(([a], [b]) => a.localeCompare(b));
}

export function sumActiveTreasuryBalancesForCurrency(
  accounts: TreasuryCurrencyAccount[],
  currency: string,
  organizationCurrency: string,
): number {
  const target = currency.trim().toUpperCase();
  return accounts.reduce((sum, account) => {
    if (!account.is_active || treasuryAccountCurrency(account, organizationCurrency) !== target) return sum;
    const balance = Number(account.balance ?? 0);
    return Number.isFinite(balance) ? sum + balance : sum;
  }, 0);
}
