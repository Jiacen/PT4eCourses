import { NextResponse } from "next/server";
import { getSession } from "./session";

export async function requireAdmin() {
  const session = await getSession();
  if (!session || session.role !== "admin") {
    return { error: NextResponse.json({ error: "请先登录后台" }, { status: 401 }) };
  }
  return { session };
}

export function jsonError(error: unknown, status = 400) {
  const message = error instanceof Error ? error.message : "请求处理失败";
  return NextResponse.json({ error: message }, { status });
}
