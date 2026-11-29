import { NextResponse } from "next/server";

import { clearSession } from "@/lib/auth/server";
import { isAllowedOrigin } from "@/lib/http/origin";

export async function POST(request?: Request) {
  if (request && !isAllowedOrigin(request)) {
    return NextResponse.json({ error: "Origin not allowed" }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  await clearSession();
  return NextResponse.json(
    { ok: true },
    {
      headers: {
        "Cache-Control": "no-store",
        "Clear-Site-Data": '"cookies", "storage", "cache"',
      },
    },
  );
}
