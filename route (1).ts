import { NextResponse } from "next/server";
import { db } from "@/lib/db";
export async function GET() {
  try { await db.$queryRaw`SELECT 1`; return NextResponse.json({ status: "ok", database: "ok", mailTransportConfigured: Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM_EMAIL) }); }
  catch { return NextResponse.json({ status: "degraded", database: "unavailable" }, { status: 503 }); }
}