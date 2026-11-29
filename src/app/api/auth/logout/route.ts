import { NextResponse } from "next/server";

import { clearSession } from "@/lib/auth/server";

export async function POST() {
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
