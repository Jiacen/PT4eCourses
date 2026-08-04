export type Course = {
  id: string;
  courseCode: string;
  title: string;
  version: string;
  days?: number | null;
  price?: number | null;
  description?: string | null;
  createdAt: string;
};

export type Material = {
  id: string;
  courseId: string;
  title: string;
  fileName: string;
  filePath: string;
  sortOrder: number;
  createdAt: string;
};

export type EventStatus = "active" | "paused" | "ended" | "archived";

export type CourseEvent = {
  id: string;
  courseId: string;
  title: string;
  city?: string | null;
  venue?: string | null;
  startsAt: string;
  endsAt: string;
  password: string;
  manualStatus: EventStatus;
  createdAt: string;
};

export type EventStudent = {
  id: string;
  eventId: string;
  phone: string;
  name?: string | null;
  note?: string | null;
  createdAt: string;
};

export type AccessLog = {
  id: string;
  eventId: string;
  phone: string;
  sessionId?: string | null;
  materialId?: string | null;
  action: string;
  ip?: string | null;
  userAgent?: string | null;
  createdAt: string;
};

export type StudentSession = {
  id: string;
  eventId: string;
  phone: string;
  sessionId: string;
  createdAt: string;
};

export type CatalogCourseRecord = {
  code: string;
  title: string;
  days: number;
  price: number | null;
  isActive: boolean;
  updatedAt: string;
};

export type StoreData = {
  courses: Course[];
  materials: Material[];
  events: CourseEvent[];
  eventStudents: EventStudent[];
  accessLogs: AccessLog[];
  studentSessions: StudentSession[];
  catalogCourses?: CatalogCourseRecord[];
};

export type EventView = CourseEvent & {
  course?: Course;
  studentCount: number;
  computedStatus: "not_started" | "active" | "ended" | "paused";
};
