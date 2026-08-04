import catalog from "./course-catalog.json";

export type CatalogCourse = {
  code: string;
  title: string;
  days: number;
  price: number | null;
  isActive: boolean;
  updatedAt?: string;
};

export function normalizeCourseCode(value: string) {
  return value
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/（新\)|\(新\)/g, "");
}

export function isExamCourseCode(value: string) {
  return normalizeCourseCode(value).endsWith("CP");
}

export const builtInCourseCatalog = (catalog as Omit<CatalogCourse, "isActive">[])
  .filter((course) => !isExamCourseCode(course.code))
  .map((course) => ({
    ...course,
    isActive: true
  }));

export function mergeCatalogCourses(overrides: CatalogCourse[]) {
  const merged = new Map(builtInCourseCatalog.map((course) => [normalizeCourseCode(course.code), course]));
  overrides.filter((course) => !isExamCourseCode(course.code)).forEach((course) => merged.set(normalizeCourseCode(course.code), course));
  return [...merged.values()].sort((a, b) => a.code.localeCompare(b.code, "zh-CN"));
}
