import { NextResponse } from "next/server";
import { z } from "zod";
import { setSession } from "@/lib/session";
import { findStudentEvents, logAccess, setActiveStudentSession } from "@/lib/store";
import { id, normalizePhone } from "@/lib/utils";

const schema = z.object({
  phone: z.string().min(1),
  password: z.string().min(1),
  eventId: z.string().optional()
});

export async function POST(request: Request) {
  const input = schema.parse(await request.json());
  const phone = normalizePhone(input.phone);
  const events = await findStudentEvents(phone, input.password);
  if (!events.length) {
    return NextResponse.json({ error: "手机号、密码或课程有效期不匹配" }, { status: 401 });
  }
  if (!input.eventId && events.length > 1) {
    return NextResponse.json({
      requiresEventSelection: true,
      events: events.map((event) => ({
        id: event.id,
        title: event.title,
        city: event.city,
        startsAt: event.startsAt,
        endsAt: event.endsAt
      }))
    });
  }
  const event = input.eventId ? events.find((item) => item.id === input.eventId) : events[0];
  if (!event) return NextResponse.json({ error: "请选择有效课程场次" }, { status: 400 });
  const sessionId = id("student_session");
  await setActiveStudentSession({ eventId: event.id, phone, sessionId });
  await setSession({ role: "student", phone, eventId: event.id, sessionId, iat: Date.now() });
  await logAccess({
    eventId: event.id,
    phone,
    sessionId,
    action: "login",
    ip: request.headers.get("x-forwarded-for"),
    userAgent: request.headers.get("user-agent")
  });
  return NextResponse.json({ ok: true });
}
