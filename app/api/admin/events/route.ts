import { NextResponse } from "next/server";
import { z } from "zod";
import { createEvent, listEvents } from "@/lib/store";
import { jsonError, requireAdmin } from "@/lib/http";

const schema = z.object({
  courseId: z.string().min(1),
  title: z.string().min(1),
  city: z.string().optional(),
  venue: z.string().optional(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  password: z.string().min(4, "固定密码至少 4 位")
});

export async function GET() {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  return NextResponse.json({ events: await listEvents() });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const input = schema.parse(await request.json());
    if (new Date(input.startsAt).getTime() >= new Date(input.endsAt).getTime()) {
      throw new Error("结束时间必须晚于开始时间");
    }
    return NextResponse.json({ event: await createEvent(input) });
  } catch (error) {
    return jsonError(error);
  }
}
