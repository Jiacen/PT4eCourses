import { NextResponse } from "next/server";
import { readPrivateFile } from "@/lib/files";
import { getSession } from "@/lib/session";
import { getMaterialForStudent, isActiveStudentSession, logAccess } from "@/lib/store";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session || session.role !== "student") {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }
  const active = await isActiveStudentSession({ eventId: session.eventId, phone: session.phone, sessionId: session.sessionId });
  if (!active) {
    return NextResponse.json({ error: "该手机号已在其他设备登录，请重新登录" }, { status: 401 });
  }
  const { id } = await params;
  const result = await getMaterialForStudent(session.phone, session.eventId, id);
  if (!result) {
    return NextResponse.json({ error: "无权访问该教材或课程已结束" }, { status: 403 });
  }
  const file = await readPrivateFile(result.material.filePath);
  await logAccess({
    eventId: session.eventId,
    phone: session.phone,
    sessionId: session.sessionId,
    materialId: id,
    action: "open_material",
    ip: request.headers.get("x-forwarded-for"),
    userAgent: request.headers.get("user-agent")
  });
  return new NextResponse(file, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${encodeURIComponent(result.material.fileName)}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
