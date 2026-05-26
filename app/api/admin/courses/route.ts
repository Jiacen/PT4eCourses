import { NextResponse } from "next/server";
import { z } from "zod";
import { findCatalogCourse, searchCatalogCourses } from "@/lib/courseCatalog";
import { assertCourseVersion } from "@/lib/courseVersion";
import { createCourse, deleteCourse, listCourses, listMaterials } from "@/lib/store";
import { jsonError, requireAdmin } from "@/lib/http";

const schema = z.object({
  courseCode: z.string().trim().min(1, "课程代号不能为空"),
  version: z.string().trim().min(1, "版本不能为空"),
  description: z.string().optional()
});

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  const url = new URL(request.url);
  const lookup = url.searchParams.get("lookup");
  if (lookup !== null) {
    return NextResponse.json({ courses: searchCatalogCourses(lookup) });
  }
  const [courses, materials] = await Promise.all([listCourses(), listMaterials()]);
  return NextResponse.json({
    courses: courses.map((course) => ({
      ...course,
      materials: materials.filter((material) => material.courseId === course.id)
    }))
  });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const input = schema.parse(await request.json());
    assertCourseVersion(input.version);
    const catalogCourse = findCatalogCourse(input.courseCode);
    if (!catalogCourse) {
      throw new Error("没有找到对应的课程代号，请确认课程表中是否存在该课程");
    }
    return NextResponse.json({
      course: await createCourse({
        courseCode: catalogCourse.code,
        title: catalogCourse.title,
        version: input.version,
        days: catalogCourse.days,
        price: catalogCourse.price,
        description: input.description
      })
    });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id) throw new Error("缺少课程 ID");
    await deleteCourse(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
