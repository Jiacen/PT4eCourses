import fs from "fs/promises";
import path from "path";
import { createClient } from "@supabase/supabase-js";
import { assertCourseVersion, normalizeCourseVersion } from "./courseVersion";
import { isExamCourseCode, mergeCatalogCourses, normalizeCourseCode, type CatalogCourse } from "./courseCatalog";
import type { AccessLog, CatalogCourseRecord, Course, CourseEvent, EventStudent, Material, StoreData } from "./types";
import { eventComputedStatus, id, nowIso } from "./utils";

const dataFile = path.join(process.cwd(), "data", "store.json");

const emptyData: StoreData = {
  courses: [],
  materials: [],
  events: [],
  eventStudents: [],
  accessLogs: [],
  studentSessions: [],
  catalogCourses: []
};

function supabaseConfigured() {
  return process.env.DATA_STORE_MODE !== "local" && Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function supabase() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false }
  });
}

async function readLocal(): Promise<StoreData> {
  try {
    const data = JSON.parse(await fs.readFile(dataFile, "utf8")) as StoreData;
    return { ...data, studentSessions: data.studentSessions || [], catalogCourses: data.catalogCourses || [] };
  } catch {
    return { ...emptyData, studentSessions: [] };
  }
}

function fromDbCatalogCourse(row: any): CatalogCourseRecord {
  return {
    code: row.code,
    title: row.title,
    days: Number(row.days),
    price: row.price === null ? null : Number(row.price),
    isActive: row.is_active,
    updatedAt: row.updated_at
  };
}

async function listCatalogOverrides() {
  if (supabaseConfigured()) {
    const { data, error } = await supabase().from("course_catalog").select("*").order("code", { ascending: true });
    if (error) throw error;
    return data.map(fromDbCatalogCourse);
  }
  return (await readLocal()).catalogCourses || [];
}

export async function listCatalogCourses(includeInactive = false) {
  const courses = mergeCatalogCourses(await listCatalogOverrides());
  return includeInactive ? courses : courses.filter((course) => course.isActive);
}

export async function findCatalogCourse(input: string) {
  const normalized = normalizeCourseCode(input);
  if (!normalized) return undefined;
  return (await listCatalogCourses()).find((course) => normalizeCourseCode(course.code) === normalized);
}

export async function searchCatalogCourses(input: string) {
  const normalized = normalizeCourseCode(input);
  if (!normalized) return [];
  const exact = (await listCatalogCourses()).find((course) => normalizeCourseCode(course.code) === normalized);
  return exact ? [exact] : [];
}

function buildCatalogRecord(input: Omit<CatalogCourse, "updatedAt">) {
  const code = input.code.trim().toUpperCase().replace(/\s+/g, "");
  const course: CatalogCourseRecord = {
    code,
    title: input.title.trim(),
    days: Number(input.days),
    price: input.price === null ? null : Number(input.price),
    isActive: input.isActive,
    updatedAt: nowIso()
  };
  if (!code || !course.title) throw new Error("课程代号和课程名称不能为空");
  if (isExamCourseCode(code)) throw new Error("CP 结尾的课程代号代表考试，不纳入教材课程库");
  if (!Number.isFinite(course.days) || course.days <= 0) throw new Error("课程天数必须大于 0");
  if (course.price !== null && (!Number.isFinite(course.price) || course.price < 0)) throw new Error("课程价格不能小于 0");
  return course;
}

function toDbCatalogCourse(course: CatalogCourseRecord) {
  return {
    code: course.code,
    title: course.title,
    days: course.days,
    price: course.price,
    is_active: course.isActive,
    updated_at: course.updatedAt
  };
}

export async function saveCatalogCourse(input: Omit<CatalogCourse, "updatedAt">) {
  const course = buildCatalogRecord(input);

  if (supabaseConfigured()) {
    const existing = (await listCatalogOverrides()).find((item) => normalizeCourseCode(item.code) === normalizeCourseCode(course.code));
    const client = supabase();
    if (existing) {
      const { error } = await client
        .from("course_catalog")
        .update(toDbCatalogCourse(course))
        .eq("code", existing.code);
      if (error) throw error;
    } else {
      const { error } = await client.from("course_catalog").insert(toDbCatalogCourse(course));
      if (error) throw error;
    }
    return course;
  }

  const data = await readLocal();
  const index = (data.catalogCourses || []).findIndex((item) => normalizeCourseCode(item.code) === normalizeCourseCode(course.code));
  if (index >= 0) data.catalogCourses![index] = course;
  else data.catalogCourses!.push(course);
  await writeLocal(data);
  return course;
}

export async function saveCatalogCourses(inputs: Array<Omit<CatalogCourse, "updatedAt">>) {
  let added = 0;
  let updated = 0;
  const existing = await listCatalogCourses(true);
  const existingCodes = new Set(existing.map((course) => normalizeCourseCode(course.code)));
  const records = inputs.map(buildCatalogRecord);
  for (const input of records) {
    if (existingCodes.has(normalizeCourseCode(input.code))) updated++;
    else added++;
  }
  if (supabaseConfigured()) {
    const { error } = await supabase().from("course_catalog").upsert(records.map(toDbCatalogCourse), { onConflict: "code" });
    if (error) throw error;
  } else {
    for (const input of records) await saveCatalogCourse(input);
  }
  return { added, updated };
}

async function writeLocal(data: StoreData) {
  await fs.mkdir(path.dirname(dataFile), { recursive: true });
  await fs.writeFile(dataFile, JSON.stringify(data, null, 2));
}

function fromDbCourse(row: any): Course {
  return {
    id: row.id,
    courseCode: row.course_code || "",
    title: row.title,
    version: row.version || row.description || "",
    days: row.days,
    price: row.price,
    description: row.description,
    createdAt: row.created_at
  };
}

function fromDbMaterial(row: any): Material {
  return {
    id: row.id,
    courseId: row.course_id,
    title: row.title,
    fileName: row.file_name,
    filePath: row.file_path,
    sortOrder: row.sort_order,
    createdAt: row.created_at
  };
}

function fromDbEvent(row: any): CourseEvent {
  return {
    id: row.id,
    courseId: row.course_id,
    title: row.title,
    city: row.city,
    venue: row.venue,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    password: row.password,
    manualStatus: row.manual_status,
    createdAt: row.created_at
  };
}

function fromDbStudent(row: any): EventStudent {
  return {
    id: row.id,
    eventId: row.event_id,
    phone: row.phone,
    name: row.name,
    note: row.note,
    createdAt: row.created_at
  };
}

export async function listCourses() {
  if (supabaseConfigured()) {
    const { data, error } = await supabase().from("courses").select("*").order("created_at", { ascending: false });
    if (error) throw error;
    return data.map(fromDbCourse);
  }
  return (await readLocal()).courses.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function sameCourseVersion(a: Pick<Course, "courseCode" | "version">, b: Pick<Course, "courseCode" | "version">) {
  return a.courseCode.trim().toLowerCase() === b.courseCode.trim().toLowerCase() && a.version.trim().toLowerCase() === b.version.trim().toLowerCase();
}

export async function createCourse(input: { courseCode: string; title: string; version: string; days?: number | null; price?: number | null; description?: string }) {
  assertCourseVersion(input.version);
  const version = normalizeCourseVersion(input.version);
  const courses = await listCourses();
  const duplicate = courses.find((course) => sameCourseVersion(course, { ...input, version }));
  if (duplicate) {
    throw new Error("该课程代号和版本已存在，请使用唯一的版本名称。");
  }
  const course: Course = {
    id: id("course"),
    courseCode: input.courseCode.trim(),
    title: input.title,
    version,
    days: input.days ?? null,
    price: input.price ?? null,
    description: input.description || null,
    createdAt: nowIso()
  };
  if (supabaseConfigured()) {
    const { error } = await supabase().from("courses").insert({
      id: course.id,
      course_code: course.courseCode,
      title: course.title,
      version: course.version,
      days: course.days,
      price: course.price,
      description: course.description,
      created_at: course.createdAt
    });
    if (error) throw error;
    return course;
  }
  const data = await readLocal();
  data.courses.push(course);
  await writeLocal(data);
  return course;
}

export async function deleteCourse(courseId: string) {
  const events = await rawEvents();
  if (events.some((event) => event.courseId === courseId && event.manualStatus !== "archived")) {
    throw new Error("该课程版本已被当前课程事件使用，不能直接删除。请先归档相关课程事件。");
  }
  const archivedEventIds = events.filter((event) => event.courseId === courseId).map((event) => event.id);
  if (supabaseConfigured()) {
    const client = supabase();
    if (archivedEventIds.length) {
      const sessionResult = await client.from("student_sessions").delete().in("event_id", archivedEventIds);
      if (sessionResult.error) throw sessionResult.error;
      const logResult = await client.from("access_logs").delete().in("event_id", archivedEventIds);
      if (logResult.error) throw logResult.error;
      const studentResult = await client.from("event_students").delete().in("event_id", archivedEventIds);
      if (studentResult.error) throw studentResult.error;
      const eventResult = await client.from("events").delete().in("id", archivedEventIds);
      if (eventResult.error) throw eventResult.error;
    }
    const { error } = await client.from("courses").delete().eq("id", courseId);
    if (error) throw error;
    return;
  }
  const data = await readLocal();
  if (archivedEventIds.length) {
    data.studentSessions = data.studentSessions.filter((session) => !archivedEventIds.includes(session.eventId));
    data.accessLogs = data.accessLogs.filter((log) => !archivedEventIds.includes(log.eventId));
    data.eventStudents = data.eventStudents.filter((student) => !archivedEventIds.includes(student.eventId));
    data.events = data.events.filter((event) => !archivedEventIds.includes(event.id));
  }
  data.courses = data.courses.filter((course) => course.id !== courseId);
  data.materials = data.materials.filter((material) => material.courseId !== courseId);
  await writeLocal(data);
}

export async function listMaterials(courseId?: string) {
  if (supabaseConfigured()) {
    let query = supabase().from("materials").select("*").order("sort_order", { ascending: true });
    if (courseId) query = query.eq("course_id", courseId);
    const { data, error } = await query;
    if (error) throw error;
    return data.map(fromDbMaterial);
  }
  const data = await readLocal();
  return data.materials
    .filter((item) => !courseId || item.courseId === courseId)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
}

export async function createMaterial(input: Omit<Material, "id" | "createdAt">) {
  const material: Material = { id: id("mat"), createdAt: nowIso(), ...input };
  if (supabaseConfigured()) {
    const { error } = await supabase().from("materials").insert({
      id: material.id,
      course_id: material.courseId,
      title: material.title,
      file_name: material.fileName,
      file_path: material.filePath,
      sort_order: material.sortOrder,
      created_at: material.createdAt
    });
    if (error) throw error;
    return material;
  }
  const data = await readLocal();
  data.materials.push(material);
  await writeLocal(data);
  return material;
}

export async function updateMaterialFile(materialId: string, input: { fileName: string; filePath: string }) {
  if (supabaseConfigured()) {
    const { error } = await supabase()
      .from("materials")
      .update({ file_name: input.fileName, file_path: input.filePath })
      .eq("id", materialId);
    if (error) throw error;
    return;
  }
  const data = await readLocal();
  const material = data.materials.find((item) => item.id === materialId);
  if (material) {
    material.fileName = input.fileName;
    material.filePath = input.filePath;
  }
  await writeLocal(data);
}

export async function listEvents() {
  const [events, courses, students] = await Promise.all([rawEvents(), listCourses(), listEventStudents()]);
  return events
    .filter((event) => event.manualStatus !== "archived")
    .map((event) => ({
      ...event,
      course: courses.find((course) => course.id === event.courseId),
      studentCount: students.filter((student) => student.eventId === event.id).length,
      computedStatus: eventComputedStatus(event)
    }))
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt));
}

export async function listArchivedEvents() {
  const [events, courses, students] = await Promise.all([rawEvents(), listCourses(), listEventStudents()]);
  return events
    .filter((event) => event.manualStatus === "archived")
    .map((event) => ({
      ...event,
      course: courses.find((course) => course.id === event.courseId),
      studentCount: students.filter((student) => student.eventId === event.id).length,
      computedStatus: eventComputedStatus(event)
    }))
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt));
}

export async function archiveExpiredEvents() {
  const now = Date.now();
  const events = await rawEvents();
  const expiredEventIds = events
    .filter((event) => event.manualStatus !== "archived" && new Date(event.endsAt).getTime() < now)
    .map((event) => event.id);
  if (!expiredEventIds.length) return 0;

  if (supabaseConfigured()) {
    const { error } = await supabase().from("events").update({ manual_status: "archived" }).in("id", expiredEventIds);
    if (error) throw error;
    return expiredEventIds.length;
  }

  const data = await readLocal();
  data.events.forEach((event) => {
    if (expiredEventIds.includes(event.id)) event.manualStatus = "archived";
  });
  await writeLocal(data);
  return expiredEventIds.length;
}

export async function deleteArchivedEvents() {
  const events = await rawEvents();
  const archivedEventIds = events.filter((event) => event.manualStatus === "archived").map((event) => event.id);
  if (!archivedEventIds.length) return 0;

  if (supabaseConfigured()) {
    const client = supabase();
    const sessionResult = await client.from("student_sessions").delete().in("event_id", archivedEventIds);
    if (sessionResult.error) throw sessionResult.error;
    const logResult = await client.from("access_logs").delete().in("event_id", archivedEventIds);
    if (logResult.error) throw logResult.error;
    const studentResult = await client.from("event_students").delete().in("event_id", archivedEventIds);
    if (studentResult.error) throw studentResult.error;
    const eventResult = await client.from("events").delete().in("id", archivedEventIds);
    if (eventResult.error) throw eventResult.error;
    return archivedEventIds.length;
  }

  const data = await readLocal();
  data.studentSessions = data.studentSessions.filter((session) => !archivedEventIds.includes(session.eventId));
  data.accessLogs = data.accessLogs.filter((log) => !archivedEventIds.includes(log.eventId));
  data.eventStudents = data.eventStudents.filter((student) => !archivedEventIds.includes(student.eventId));
  data.events = data.events.filter((event) => !archivedEventIds.includes(event.id));
  await writeLocal(data);
  return archivedEventIds.length;
}

async function rawEvents() {
  if (supabaseConfigured()) {
    const { data, error } = await supabase().from("events").select("*").order("starts_at", { ascending: false });
    if (error) throw error;
    return data.map(fromDbEvent);
  }
  return (await readLocal()).events;
}

async function assertEventTitleUnique(title: string, eventId?: string) {
  const normalizedTitle = title.trim();
  const events = await rawEvents();
  const duplicate = events.find((event) => event.id !== eventId && event.title.trim() === normalizedTitle);
  if (duplicate) {
    throw new Error("课程事件名称已存在，请使用唯一的课程事件名称。");
  }
}

export async function createEvent(input: Omit<CourseEvent, "id" | "createdAt" | "manualStatus">) {
  await assertEventTitleUnique(input.title);
  const event: CourseEvent = { ...input, id: id("event"), manualStatus: "active", createdAt: nowIso() };
  if (supabaseConfigured()) {
    const { error } = await supabase().from("events").insert({
      id: event.id,
      course_id: event.courseId,
      title: event.title,
      city: event.city,
      venue: event.venue,
      starts_at: event.startsAt,
      ends_at: event.endsAt,
      password: event.password,
      manual_status: event.manualStatus,
      created_at: event.createdAt
    });
    if (error) throw error;
    return event;
  }
  const data = await readLocal();
  data.events.push(event);
  await writeLocal(data);
  return event;
}

export async function updateEvent(eventId: string, input: Omit<CourseEvent, "id" | "createdAt" | "manualStatus">) {
  await assertEventTitleUnique(input.title, eventId);
  if (supabaseConfigured()) {
    const { error } = await supabase()
      .from("events")
      .update({
        course_id: input.courseId,
        title: input.title,
        city: input.city,
        venue: input.venue,
        starts_at: input.startsAt,
        ends_at: input.endsAt,
        password: input.password
      })
      .eq("id", eventId);
    if (error) throw error;
    return;
  }
  const data = await readLocal();
  const event = data.events.find((item) => item.id === eventId);
  if (event) {
    event.courseId = input.courseId;
    event.title = input.title;
    event.city = input.city;
    event.venue = input.venue;
    event.startsAt = input.startsAt;
    event.endsAt = input.endsAt;
    event.password = input.password;
  }
  await writeLocal(data);
}

export async function setEventStatus(eventId: string, manualStatus: CourseEvent["manualStatus"]) {
  if (supabaseConfigured()) {
    const { error } = await supabase().from("events").update({ manual_status: manualStatus }).eq("id", eventId);
    if (error) throw error;
    return;
  }
  const data = await readLocal();
  const event = data.events.find((item) => item.id === eventId);
  if (event) event.manualStatus = manualStatus;
  await writeLocal(data);
}

export async function listEventStudents(eventId?: string) {
  if (supabaseConfigured()) {
    let query = supabase().from("event_students").select("*").order("created_at", { ascending: false });
    if (eventId) query = query.eq("event_id", eventId);
    const { data, error } = await query;
    if (error) throw error;
    return data.map(fromDbStudent);
  }
  const data = await readLocal();
  return data.eventStudents.filter((student) => !eventId || student.eventId === eventId);
}

export async function replaceEventStudents(eventId: string, students: Array<{ phone: string; name?: string; note?: string }>) {
  const rows: EventStudent[] = students.map((student) => ({
    id: id("stu"),
    eventId,
    phone: student.phone,
    name: student.name || null,
    note: student.note || null,
    createdAt: nowIso()
  }));
  if (supabaseConfigured()) {
    const client = supabase();
    const deleteResult = await client.from("event_students").delete().eq("event_id", eventId);
    if (deleteResult.error) throw deleteResult.error;
    if (!rows.length) return rows;
    const { error } = await client.from("event_students").insert(
      rows.map((row) => ({
        id: row.id,
        event_id: row.eventId,
        phone: row.phone,
        name: row.name,
        note: row.note,
        created_at: row.createdAt
      }))
    );
    if (error) throw error;
    return rows;
  }
  const data = await readLocal();
  data.eventStudents = data.eventStudents.filter((student) => student.eventId !== eventId).concat(rows);
  await writeLocal(data);
  return rows;
}

export async function findStudentEvents(phone: string, password: string) {
  const [events, students] = await Promise.all([rawEvents(), listEventStudents()]);
  const boundEventIds = new Set(students.filter((student) => student.phone === phone).map((student) => student.eventId));
  return events.filter((event) => boundEventIds.has(event.id) && event.password === password && eventComputedStatus(event) === "active");
}

export async function getStudentContext(phone: string, eventId: string) {
  const [events, students, courses, materials] = await Promise.all([rawEvents(), listEventStudents(eventId), listCourses(), listMaterials()]);
  const event = events.find((item) => item.id === eventId);
  const bound = students.some((student) => student.phone === phone);
  if (!event || !bound || eventComputedStatus(event) !== "active") return null;
  const course = courses.find((item) => item.id === event.courseId);
  return {
    phone,
    event,
    course,
    materials: materials.filter((material) => material.courseId === event.courseId).sort((a, b) => a.sortOrder - b.sortOrder)
  };
}

export async function getMaterialForStudent(phone: string, eventId: string, materialId: string) {
  const context = await getStudentContext(phone, eventId);
  if (!context) return null;
  const material = context.materials.find((item) => item.id === materialId);
  if (!material) return null;
  return { context, material };
}

export async function logAccess(input: Omit<AccessLog, "id" | "createdAt">) {
  const log: AccessLog = { id: id("log"), createdAt: nowIso(), ...input };
  if (supabaseConfigured()) {
    const { error } = await supabase().from("access_logs").insert({
      id: log.id,
      event_id: log.eventId,
      phone: log.phone,
      session_id: log.sessionId,
      material_id: log.materialId,
      action: log.action,
      ip: log.ip,
      user_agent: log.userAgent,
      created_at: log.createdAt
    });
    if (error) throw error;
    return log;
  }
  const data = await readLocal();
  data.accessLogs.push(log);
  await writeLocal(data);
  return log;
}

export async function setActiveStudentSession(input: { eventId: string; phone: string; sessionId: string }) {
  const row = { id: id("sess"), ...input, createdAt: nowIso() };
  if (supabaseConfigured()) {
    const client = supabase();
    await client.from("student_sessions").delete().eq("event_id", input.eventId).eq("phone", input.phone);
    const { error } = await client.from("student_sessions").insert({
      id: row.id,
      event_id: row.eventId,
      phone: row.phone,
      session_id: row.sessionId,
      created_at: row.createdAt
    });
    if (error) throw error;
    return row;
  }
  const data = await readLocal();
  data.studentSessions = (data.studentSessions || []).filter((item) => item.eventId !== input.eventId || item.phone !== input.phone);
  data.studentSessions.push(row);
  await writeLocal(data);
  return row;
}

export async function isActiveStudentSession(input: { eventId: string; phone: string; sessionId: string }) {
  if (supabaseConfigured()) {
    const { data, error } = await supabase()
      .from("student_sessions")
      .select("session_id")
      .eq("event_id", input.eventId)
      .eq("phone", input.phone)
      .maybeSingle();
    if (error) throw error;
    return data?.session_id === input.sessionId;
  }
  const data = await readLocal();
  return (data.studentSessions || []).some(
    (item) => item.eventId === input.eventId && item.phone === input.phone && item.sessionId === input.sessionId
  );
}

export async function listLogs(eventId?: string) {
  if (supabaseConfigured()) {
    let query = supabase().from("access_logs").select("*").order("created_at", { ascending: false }).limit(200);
    if (eventId) query = query.eq("event_id", eventId);
    const { data, error } = await query;
    if (error) throw error;
    return data.map((row: any) => ({
      id: row.id,
      eventId: row.event_id,
      phone: row.phone,
      sessionId: row.session_id,
      materialId: row.material_id,
      action: row.action,
      ip: row.ip,
      userAgent: row.user_agent,
      createdAt: row.created_at
    })) as AccessLog[];
  }
  const data = await readLocal();
  return data.accessLogs.filter((log) => !eventId || log.eventId === eventId).slice(-200).reverse();
}
