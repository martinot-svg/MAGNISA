import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCronAuthorizationError } from "@/lib/cron-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const BFM_PROVIDER_RATES_URL = "https://api.frankfurter.dev/v2/providers/bfm/rates?base=MGA&quotes=EUR,USD";
const BFM_SOURCE_URL = "https://www.banky-foibe.mg/";

type ProviderRate = {
  date?: unknown;
  base?: unknown;
  quote?: unknown;
  rate?: unknown;
};

function validIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function antananarivoDate() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Indian/Antananarivo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export async function GET(request: Request) {
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production") {
    return NextResponse.json({ ok: true, skipped: "BFM synchronization runs only in production" });
  }
  const authError = getCronAuthorizationError(
    process.env.CRON_SECRET,
    request.headers.get("authorization"),
  );
  if (authError === 503) {
    return NextResponse.json({ error: "Cron authentication is not configured" }, { status: 503 });
  }
  if (authError === 401) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const response = await fetch(BFM_PROVIDER_RATES_URL, {
      headers: { accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) {
      console.error("BFM rates provider returned", response.status);
      return NextResponse.json({ error: "BFM rate source is temporarily unavailable" }, { status: 502 });
    }

    const payload: unknown = await response.json();
    if (!Array.isArray(payload)) {
      return NextResponse.json({ error: "Unexpected BFM provider response" }, { status: 502 });
    }

    const rows = payload as ProviderRate[];
    const selected = rows.filter((row) =>
      row.base === "MGA" &&
      (row.quote === "EUR" || row.quote === "USD") &&
      validIsoDate(row.date) &&
      typeof row.rate === "number" &&
      Number.isFinite(row.rate) &&
      row.rate > 0
    );

    if (!selected.length) {
      return NextResponse.json({ error: "No valid EUR/USD BFM reference rates were returned" }, { status: 502 });
    }

    const today = antananarivoDate();
    const latestByCurrency = new Map<"EUR" | "USD", ProviderRate>();
    for (const row of selected) {
      const currency = row.quote as "EUR" | "USD";
      const previous = latestByCurrency.get(currency);
      if (!previous || String(row.date) > String(previous.date)) latestByCurrency.set(currency, row);
    }

    const rates = (["EUR", "USD"] as const).flatMap((currency) => {
      const row = latestByCurrency.get(currency);
      if (!row || !validIsoDate(row.date)) return [];
      const rateDate = row.date;
      if (rateDate > today) throw new Error("BFM provider returned a future publication date");
      const ageDays = Math.floor(
        (Date.parse(`${today}T00:00:00.000Z`) - Date.parse(`${rateDate}T00:00:00.000Z`)) / 86_400_000,
      );
      if (ageDays > 3) return [];
      const foreignPerMGA = Number(row.rate);
      if (!Number.isFinite(foreignPerMGA) || foreignPerMGA <= 0) return [];
      return [{
        base_currency: currency,
        quote_currency: "MGA",
        rate: 1 / foreignPerMGA,
        source_code: "BFM_REFERENCE",
        source_label: "Banky Foiben’i Madagasikara (BFM) · Frankfurter provider BFM",
        source_url: BFM_SOURCE_URL,
        rate_date: rateDate,
        checked_at: new Date().toISOString(),
      }];
    });

    if (!rates.length) {
      const newestDate = [...latestByCurrency.values()]
        .map((row) => String(row.date))
        .sort()
        .at(-1) ?? null;
      return NextResponse.json({
        ok: false,
        stale: true,
        rateDate: newestDate,
        message: "No fresh EUR/USD BFM reference rate was available; no new rates were stored.",
      }, { status: 200 });
    }

    const supabase = createAdminClient();
    const { error } = await supabase
      .from("currency_exchange_rates")
      .upsert(rates, {
        onConflict: "base_currency,quote_currency,source_code,rate_date",
        ignoreDuplicates: false,
      });
    if (error) {
      console.error("BFM rates persistence failed", error);
      return NextResponse.json({ error: "Unable to persist BFM reference rates" }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      source: "BFM_REFERENCE",
      rateDates: rates.map(({ base_currency, rate_date }) => ({ currency: base_currency, date: rate_date })),
      checkedAt: new Date().toISOString(),
      partial: rates.length !== 2,
      stored: rates.map(({ base_currency, rate }) => ({ currency: base_currency, rate })),
    });
  } catch (error) {
    console.error("BFM rate synchronization failed", error);
    return NextResponse.json({ error: "BFM rate synchronization failed" }, { status: 500 });
  }
}
