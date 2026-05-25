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
  let message = "请求处理失败";
  if (error instanceof Error) {
    message = error.message;
  } else if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
    message = error.message;
  }
  return NextResponse.json({ error: message }, { status });
}
