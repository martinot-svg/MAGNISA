export type TreasuryForecastItem = {
  due_date?: string | null;
  amount: number;
  reference?: string | null;
  source?: string | null;
  due_state?: string | null;
};

export type TreasuryForecastDay = {
  date: string;
  inflows: number;
  outflows: number;
  net: number;
  closingBalance: number;
  overdueItems: number;
  references: string[];
};

export type TreasuryForecastProjection = {
  openingBalance: number;
  closingBalance: number;
  currency: string;
  days: TreasuryForecastDay[];
  unscheduledCount: number;
  unscheduledAmount: number;
  overdueCount: number;
};

/**
 * Indicative cash projection based only on dated, permission-filtered due items.
 * Past-due items are shown at the as-of date and explicitly counted as overdue.
 * Unscheduled payroll and undated invoices are excluded from the balance curve.
 */
export function buildTreasuryForecastProjection(input: {
  asOfDate: string;
  openingBalance: number;
  currency: string;
  receivables: TreasuryForecastItem[];
  supplierPayables: TreasuryForecastItem[];
  loanInstallments: TreasuryForecastItem[];
  unscheduled?: TreasuryForecastItem[];
}): TreasuryForecastProjection {
  const [year, month, day] = input.asOfDate.split("-").map(Number);
  const calendarDate = new Date(Date.UTC(year, month - 1, day));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.asOfDate) || calendarDate.getUTCFullYear() !== year || calendarDate.getUTCMonth() !== month - 1 || calendarDate.getUTCDate() !== day) {
    throw new Error("Date de référence de prévision invalide.");
  }
  if (!Number.isFinite(input.openingBalance)) throw new Error("Solde d'ouverture de prévision invalide.");

  const buckets = new Map<string, TreasuryForecastDay>();
  let overdueCount = 0;
  let unscheduledCount = 0;
  let unscheduledAmount = 0;

  const addItems = (items: TreasuryForecastItem[], direction: 1 | -1) => {
    for (const item of items) {
      const amount = Number(item.amount);
      if (!Number.isFinite(amount) || amount < 0) continue;
      if (!item.due_date || !/^\d{4}-\d{2}-\d{2}$/.test(item.due_date)) {
        unscheduledCount++;
        unscheduledAmount += amount;
        continue;
      }
      const isOverdue = item.due_date < input.asOfDate;
      if (isOverdue) overdueCount++;
      const date = isOverdue ? input.asOfDate : item.due_date;
      const bucket = buckets.get(date) ?? {
        date, inflows: 0, outflows: 0, net: 0, closingBalance: 0, overdueItems: 0, references: [],
      };
      if (direction > 0) bucket.inflows += amount;
      else bucket.outflows += amount;
      bucket.net += direction * amount;
      if (isOverdue) bucket.overdueItems++;
      if (item.reference) bucket.references.push(item.reference);
      buckets.set(date, bucket);
    }
  };

  addItems(input.receivables, 1);
  addItems(input.supplierPayables, -1);
  addItems(input.loanInstallments, -1);
  for (const item of input.unscheduled ?? []) {
    const amount = Number(item.amount);
    if (!Number.isFinite(amount) || amount < 0) continue;
    unscheduledCount++;
    unscheduledAmount += amount;
  }

  let balance = input.openingBalance;
  const days = [...buckets.values()].sort((a, b) => a.date.localeCompare(b.date)).map((day) => {
    balance += day.net;
    return { ...day, closingBalance: balance, references: [...new Set(day.references)] };
  });
  return {
    openingBalance: input.openingBalance,
    closingBalance: balance,
    currency: input.currency.toUpperCase(),
    days,
    unscheduledCount,
    unscheduledAmount,
    overdueCount,
  };
}
