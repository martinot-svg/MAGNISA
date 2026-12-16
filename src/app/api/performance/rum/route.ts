import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireOrganization } from "@/lib/current-org";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const metricSchema = z.object({
  route_group: z.enum(["dashboard", "finance", "sales", "hr", "projects", "settings", "other"]),
  device_class: z.enum(["mobile", "tablet", "desktop"]),
  metric_name: z.enum(["LCP", "INP", "CLS"]),
  metric_value: z.number().finite().min(0).max(60000),
  metric_rating: z.enum(["good", "needs-improvement", "poor"]),
  navigation_type: z.enum(["navigate", "reload", "back_forward", "prerender"]),
});

const payloadSchema = z.object({ metrics: z.array(metricSchema.superRefine((metric, ctx) => {
  if (metric.metric_name === "CLS" && metric.metric_value > 10) {
    ctx.addIssue({ code: "custom", message: "CLS value is outside the accepted range." });
  }
})).min(1).max(3) })
  .superRefine(({ metrics }, ctx) => {
    const names = metrics.map((metric) => metric.metric_name);
    if (new Set(names).size !== names.length) {
      ctx.addIssue({ code: "custom", message: "Duplicate metric names are not allowed." });
    }
  });

export async function GET() {
  try {
    const { supabase, organizationId } = await requireOrganization();
    const { data, error } = await supabase.rpc("performance_metrics_summary", {
      p_org: organizationId,
      p_days: 28,
    });
    if (error) return NextResponse.json({ ok: false }, { status: 503 });
    return NextResponse.json(data ?? { days: 28, groups: [] }, {
      status: 200,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { supabase, organizationId } = await requireOrganization();
    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > 4096) {
      return NextResponse.json({ ok: false }, { status: 413 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ ok: false }, { status: 400 });
    }

    const parsed = payloadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false }, { status: 400 });
    }

    const rows = parsed.data.metrics.map((metric) => ({
      ...metric,
      organization_id: organizationId,
    }));
    const { error } = await (supabase as any).from("performance_metrics").insert(rows);
    if (error) {
      return NextResponse.json({ ok: false }, { status: 503 });
    }

    return NextResponse.json({ ok: true }, { status: 202 });
  } catch {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
}
