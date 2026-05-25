import catalog from "./course-catalog.json";

export type CatalogCourse = {
  code: string;
  title: string;
  days: number;
  price: number | null;
};

function normalizeCode(value: string) {
  return value
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/（新\)|\(新\)/g, "");
}

export const courseCatalog = catalog as CatalogCourse[];

export function findCatalogCourse(input: string) {
  const normalized = normalizeCode(input);
  return courseCatalog.find((course) => normalizeCode(course.code) === normalized);
}

export function searchCatalogCourses(input: string) {
  const normalized = normalizeCode(input);
  if (!normalized) return [];
  const exact = courseCatalog.find((course) => normalizeCode(course.code) === normalized);
  return exact ? [exact] : [];
}
