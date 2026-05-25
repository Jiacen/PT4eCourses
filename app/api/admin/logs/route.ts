import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/http";
import { listLogs } from "@/lib/store";

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  const { searchParams } = new URL(request.url);
  return NextResponse.json({ logs: await listLogs(searchParams.get("eventId") || undefined) });
}
