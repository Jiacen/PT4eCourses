import path from "path";
import { NextResponse } from "next/server";
import { findCatalogCourse } from "@/lib/courseCatalog";
import { assertCourseVersion } from "@/lib/courseVersion";
import { savePrivatePdf } from "@/lib/files";
import { jsonError, requireAdmin } from "@/lib/http";
import { createCourse, createMaterial, listCourses, listMaterials, updateMaterialFile } from "@/lib/store";

function titleFromPath(filePath: string) {
  const parsed = path.parse(filePath.replace(/\\/g, "/"));
  return parsed.name || filePath;
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const form = await request.formData();
    const courseCode = String(form.get("courseCode") || "").trim();
    const version = String(form.get("version") || "").trim();
    const overwrite = String(form.get("overwrite") || "") === "true";
    const files = form.getAll("files").filter((item): item is File => item instanceof File);
    const paths = JSON.parse(String(form.get("paths") || "[]")) as string[];

    if (!courseCode) throw new Error("请输入课程代号");
    if (!version) throw new Error("请输入版本");
    assertCourseVersion(version);
    if (!files.length) throw new Error("请选择至少一个 PDF 文件或课件文件夹");

    const catalogCourse = findCatalogCourse(courseCode);
    if (!catalogCourse) throw new Error("没有找到对应的课程代号，请确认课程表中是否存在该课程");

    const courses = await listCourses();
    const existing = courses.find((course) => course.courseCode === catalogCourse.code && course.version === version);
    const duplicateByCase = courses.find(
      (course) => course.courseCode.toLowerCase() === catalogCourse.code.toLowerCase() && course.version.toLowerCase() === version.toLowerCase()
    );
    if (!existing && duplicateByCase) {
      throw new Error(`该课程代号下已存在版本「${duplicateByCase.version}」，版本名称不能只靠大小写区分。`);
    }
    const course =
      existing ||
      (await createCourse({
        courseCode: catalogCourse.code,
        title: catalogCourse.title,
        version,
        days: catalogCourse.days,
        price: catalogCourse.price,
        description: version
      }));

    const items = files
      .map((file, index) => ({
        file,
        relativePath: paths[index] || file.name
      }))
      .filter((item) => item.file.name.toLowerCase().endsWith(".pdf") || item.file.type === "application/pdf")
      .sort((a, b) => a.relativePath.localeCompare(b.relativePath, "zh-CN"));

    if (!items.length) throw new Error("所选文件夹中没有 PDF 文件");

    const existingMaterials = await listMaterials(course.id);
    const existingByTitle = new Map(existingMaterials.map((material) => [material.title, material]));
    const materials = [];
    let skipped = 0;
    let overwritten = 0;
    for (let index = 0; index < items.length; index++) {
      const title = titleFromPath(items[index].relativePath);
      const existingMaterial = existingByTitle.get(title);
      const saved = await savePrivatePdf(items[index].file);
      if (existingMaterial) {
        if (overwrite) {
          await updateMaterialFile(existingMaterial.id, saved);
          overwritten++;
          continue;
        }
        skipped++;
        continue;
      }
      materials.push(
        await createMaterial({
          courseId: course.id,
          title,
          fileName: saved.fileName,
          filePath: saved.filePath,
          sortOrder: index
        })
      );
    }

    return NextResponse.json({ course, materials, skipped, overwritten, reusedCourse: Boolean(existing) });
  } catch (error) {
    return jsonError(error);
  }
}
