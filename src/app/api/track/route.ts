import { NextResponse } from "next/server";
import { z } from "zod";

import { readBoundedBody } from "@/lib/http/body";
import { isAllowedOrigin } from "@/lib/http/origin";

const TrackSchema = z.object({
  event: z.enum(["fix_click", "check_run", "share", "cinema"]),
  target: z.string().max(40).optional(),
  cve: z.string().max(24).optional(),
});

/** Minimal, anonymous product events (no cookies, no IPs stored). Bounded and strictly validated. */
export async function POST(request: Request) {
  if (!isAllowedOrigin(request)) {
    return NextResponse.json({ ok: false }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  const bytes = await readBoundedBody(request, 4_096).catch(() => null);
  if (!bytes) return NextResponse.json({ ok: false }, { status: 413 });
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  const parsed = TrackSchema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ ok: false }, { status: 400 });
  const { event, target, cve } = parsed.data;
  console.info(JSON.stringify({ ghm_event: event, target, cve, at: new Date().toISOString() }));
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
