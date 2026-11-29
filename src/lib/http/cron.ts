import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/** Vercel Cron sends "Authorization: Bearer <CRON_SECRET>". Constant-time comparison rejects everything else. */
export function isAuthorizedCron(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get("authorization");
  if (!secret || !header) return false;
  return timingSafeEqual(sha256(header), sha256(`Bearer ${secret}`));
}
