import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireAdmin } from "@/lib/http";
import { setEventStatus } from "@/lib/store";

const schema = z.object({
  manualStatus: z.enum(["active", "paused", "ended", "archived"])
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const { id } = await params;
    const input = schema.parse(await request.json());
    await setEventStatus(id, input.manualStatus);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
