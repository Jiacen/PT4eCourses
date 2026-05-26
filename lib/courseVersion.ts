export const courseVersionPattern = /^\d{2}\.\d{2}\.\d{2}$/;

export function normalizeCourseVersion(version: string) {
  return version.trim();
}

export function assertCourseVersion(version: string) {
  if (!courseVersionPattern.test(normalizeCourseVersion(version))) {
    throw new Error("版本格式必须为 00.00.00，例如 19.00.00。");
  }
}
