import { isExamCourseCode, type CatalogCourse } from "./courseCatalog";
import type { CatalogCourseRecord, Course } from "./types";
import { nowIso } from "./utils";

export function buildCatalogRecord(input: Omit<CatalogCourse, "updatedAt">): CatalogCourseRecord {
  const course = {
    code: input.code.trim().toUpperCase().replace(/\s+/g, ""),
    title: input.title.trim(),
    days: Number(input.days),
    price: input.price === null ? null : Number(input.price),
    isActive: input.isActive,
    updatedAt: nowIso()
  };
  if (!course.code || !course.title) throw new Error("课程代号和课程名称不能为空");
  if (isExamCourseCode(course.code)) throw new Error("CP 结尾的课程代号代表考试，不纳入教材课程库");
  if (!Number.isFinite(course.days) || course.days <= 0) throw new Error("课程天数必须大于 0");
  if (course.price !== null && (!Number.isFinite(course.price) || course.price < 0)) throw new Error("课程价格不能小于 0");
  return course;
}

export function sameCourseVersion(a: Pick<Course, "courseCode" | "version">, b: Pick<Course, "courseCode" | "version">) {
  return a.courseCode.trim().toLowerCase() === b.courseCode.trim().toLowerCase()
    && a.version.trim().toLowerCase() === b.version.trim().toLowerCase();
}
