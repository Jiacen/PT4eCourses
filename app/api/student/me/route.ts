import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { getStudentContext, isActiveStudentSession } from "@/lib/store";

export async function GET() {
  const session = await getSession();
  if (!session || session.role !== "student") {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }
  const active = await isActiveStudentSession({ eventId: session.eventId, phone: session.phone, sessionId: session.sessionId });
  if (!active) {
    return NextResponse.json({ authenticated: false, error: "该手机号已在其他设备登录" }, { status: 401 });
  }
  const context = await getStudentContext(session.phone, session.eventId);
  if (!context) {
    return NextResponse.json({ authenticated: false, error: "课程不在有效期内" }, { status: 403 });
  }
  return NextResponse.json({
    authenticated: true,
    phone: context.phone,
    event: {
      id: context.event.id,
      title: context.event.title,
      city: context.event.city,
      startsAt: context.event.startsAt,
      endsAt: context.event.endsAt
    },
    course: context.course,
    materials: context.materials.map((material) => ({
      id: material.id,
      title: material.title,
      sortOrder: material.sortOrder
    }))
  });
}
