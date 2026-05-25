import { NextResponse } from "next/server";
import { z } from "zod";
import { setSession } from "@/lib/session";

const schema = z.object({ password: z.string().min(1) });

export async function POST(request: Request) {
  const body = schema.parse(await request.json());
  const expected = process.env.ADMIN_PASSWORD || "admin123";
  if (body.password !== expected) {
    return NextResponse.json({ error: "后台密码不正确" }, { status: 401 });
  }
  await setSession({ role: "admin", iat: Date.now() });
  return NextResponse.json({ ok: true });
}
