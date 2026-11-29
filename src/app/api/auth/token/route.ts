import { NextResponse } from "next/server";
import { z } from "zod";

import { exchangeCode, getUserInfo, setSession } from "@/lib/auth/server";
import { readBoundedBody } from "@/lib/http/body";
import { isAllowedOrigin } from "@/lib/http/origin";

const TokenSchema = z.object({
  code: z.string().min(1).max(2048),
  verifier: z.string().min(1).max(512),
});

export async function POST(request: Request) {
  if (!isAllowedOrigin(request)) {
    return NextResponse.json({ error: "Origin not allowed" }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  const bytes = await readBoundedBody(request, 8_192).catch(() => null);
  if (!bytes) return NextResponse.json({ error: "Request too large" }, { status: 413 });
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return NextResponse.json({ error: "missing code" }, { status: 400 });
  }
  const parsed = TokenSchema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: "missing code" }, { status: 400 });
  const tokens = await exchangeCode(parsed.data.code, parsed.data.verifier);
  if (!tokens) return NextResponse.json({ error: "Sign in failed. Please try again." }, { status: 401 });
  await setSession(tokens);
  const info = await getUserInfo(tokens.access_token);
  return NextResponse.json(
    {
      user: info ? { id: info.sub, email: info.email, name: info.name, picture: info.picture } : null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
