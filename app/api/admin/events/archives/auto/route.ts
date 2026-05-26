import { NextResponse } from "next/server";
import { jsonError, requireAdmin } from "@/lib/http";
import { archiveExpiredEvents } from "@/lib/store";

export async function POST() {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const count = await archiveExpiredEvents();
    return NextResponse.json({ count });
  } catch (error) {
    return jsonError(error);
  }
}
