import { NextResponse, type NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  if (process.env.MAINTENANCE_MODE === "1" && request.nextUrl.pathname !== "/api/admin/environment") {
    return NextResponse.json({ error: "系统维护中，请稍后重试" }, {
      status: 503,
      headers: { "Retry-After": "60", "Cache-Control": "no-store" }
    });
  }
  return NextResponse.next();
}

export const config = { matcher: "/api/:path*" };
