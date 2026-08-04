import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireAdmin } from "@/lib/http";
import { listCatalogCourses, saveCatalogCourse } from "@/lib/store";

const schema = z.object({
  code: z.string().trim().min(1, "课程代号不能为空"),
  title: z.string().trim().min(1, "课程名称不能为空"),
  days: z.coerce.number().positive("课程天数必须大于 0"),
  price: z.union([z.coerce.number().min(0, "课程价格不能小于 0"), z.null()]),
  isActive: z.boolean().default(true)
});

export async function GET() {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  return NextResponse.json({ courses: await listCatalogCourses(true) });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const course = await saveCatalogCourse(schema.parse(await request.json()));
    return NextResponse.json({ course });
  } catch (error) {
    return jsonError(error);
  }
}
