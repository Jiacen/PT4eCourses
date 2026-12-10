import type { PoolClient, QueryResultRow } from "pg";
import { mergeCatalogCourses, normalizeCourseCode, type CatalogCourse } from "./courseCatalog";
import { assertCourseVersion, normalizeCourseVersion } from "./courseVersion";
import { query, transaction } from "./database";
import { describePrivatePdf } from "./files";
import { buildCatalogRecord, sameCourseVersion } from "./storeRules";
import type { AccessLog, CatalogCourseRecord, Course, CourseEvent, EventStudent, Material } from "./types";
import { eventComputedStatus, id, nowIso } from "./utils";

type Row = QueryResultRow;
function iso(value: Date | string) { return value instanceof Date ? value.toISOString() : new Date(value).toISOString(); }
function nullableNumber(value: unknown) { return value === null || value === undefined ? null : Number(value); }
function course(row: Row): Course {
  return { id: row.id, courseCode: row.course_code, title: row.title, version: row.version,
    days: nullableNumber(row.days), price: nullableNumber(row.price), description: row.description, createdAt: iso(row.created_at) };
}
function material(row: Row): Material {
  return { id: row.id, courseId: row.course_id, title: row.title, fileName: row.file_name,
    filePath: row.file_path, sortOrder: row.sort_order, createdAt: iso(row.created_at) };
}
function event(row: Row): CourseEvent {
  return { id: row.id, courseId: row.course_id, title: row.title, city: row.city, venue: row.venue,
    startsAt: iso(row.starts_at), endsAt: iso(row.ends_at), password: row.password,
    manualStatus: row.manual_status, createdAt: iso(row.created_at) };
}
function student(row: Row): EventStudent {
  return { id: row.id, eventId: row.event_id, phone: row.phone, name: row.name, note: row.note, createdAt: iso(row.created_at) };
}
function catalog(row: Row): CatalogCourseRecord {
  return { code: row.code, title: row.title, days: Number(row.days), price: nullableNumber(row.price),
    isActive: row.is_active, updatedAt: iso(row.updated_at) };
}

export async function listCatalogCourses(includeInactive = false) {
  const { rows } = await query("select * from ebook.course_catalog order by code");
  const courses = mergeCatalogCourses(rows.map(catalog));
  return includeInactive ? courses : courses.filter((item) => item.isActive);
}
export async function findCatalogCourse(input: string) {
  const code = normalizeCourseCode(input);
  return code ? (await listCatalogCourses()).find((item) => normalizeCourseCode(item.code) === code) : undefined;
}
export async function searchCatalogCourses(input: string) {
  const found = await findCatalogCourse(input);
  return found ? [found] : [];
}
async function writeCatalog(client: PoolClient, item: CatalogCourseRecord) {
  await client.query(`insert into ebook.course_catalog(code,title,days,price,is_active,updated_at)
    values($1,$2,$3,$4,$5,$6) on conflict(code) do update set title=excluded.title,days=excluded.days,
    price=excluded.price,is_active=excluded.is_active,updated_at=excluded.updated_at`,
  [item.code,item.title,item.days,item.price,item.isActive,item.updatedAt]);
}
export async function saveCatalogCourse(input: Omit<CatalogCourse, "updatedAt">) {
  const item = buildCatalogRecord(input);
  await transaction(async (client) => { await writeCatalog(client, item); });
  return item;
}
export async function saveCatalogCourses(inputs: Array<Omit<CatalogCourse, "updatedAt">>) {
  const records = inputs.map(buildCatalogRecord);
  const existing = new Set((await listCatalogCourses(true)).map((item) => normalizeCourseCode(item.code)));
  const updated = records.filter((item) => existing.has(normalizeCourseCode(item.code))).length;
  await transaction(async (client) => { for (const item of records) await writeCatalog(client, item); });
  return { added: records.length - updated, updated };
}

export async function listCourses() {
  return (await query("select * from ebook.courses order by created_at desc")).rows.map(course);
}
export async function createCourse(input: { courseCode: string; title: string; version: string; days?: number | null; price?: number | null; description?: string }) {
  assertCourseVersion(input.version);
  const version = normalizeCourseVersion(input.version);
  if ((await listCourses()).some((item) => sameCourseVersion(item, { ...input, version }))) {
    throw new Error("该课程代号和版本已存在，请使用唯一的版本名称。");
  }
  const item: Course = { id: id("course"), courseCode: input.courseCode.trim(), title: input.title, version,
    days: input.days ?? null, price: input.price ?? null, description: input.description || null, createdAt: nowIso() };
  await transaction(async (client) => {
    const book = await client.query(`insert into library.textbooks(id,course_code,title) values($1,$2,$3)
      on conflict(course_code) do update set title=excluded.title returning id`,
    [id("book"),normalizeCourseCode(item.courseCode),item.title]);
    const edition = await client.query(`insert into library.versions(id,textbook_id,kind,version_name,status)
      values($1,$2,'reading',$3,'published') on conflict(textbook_id,kind,version_name)
      do update set status='published' returning id`, [id("edition"),book.rows[0].id,version]);
    await client.query("update library.version_files set is_current=false where version_id=$1 and is_current", [edition.rows[0].id]);
    await client.query(`insert into ebook.courses(id,course_code,title,version,days,price,description,created_at,library_version_id)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [item.id,item.courseCode,item.title,item.version,item.days,item.price,item.description,item.createdAt,edition.rows[0].id]);
  });
  return item;
}
export async function deleteCourse(courseId: string) {
  await transaction(async (client) => {
    const selected = await client.query("select library_version_id from ebook.courses where id=$1 for update", [courseId]);
    if (!selected.rows.length) return;
    const active = await client.query("select 1 from ebook.events where course_id=$1 and manual_status<>'archived' limit 1", [courseId]);
    if (active.rows.length) throw new Error("该课程版本已被当前课程事件使用，不能直接删除。请先归档相关课程事件。");
    await client.query("delete from ebook.events where course_id=$1 and manual_status='archived'", [courseId]);
    await client.query("delete from ebook.courses where id=$1", [courseId]);
    await client.query("update library.versions set status='archived' where id=$1", [selected.rows[0].library_version_id]);
  });
}

const materialSelect = `select m.id,m.course_id,m.title,m.file_name,m.sort_order,m.created_at,f.storage_key as file_path
  from ebook.materials m join library.files f on f.id=m.library_file_id and f.kind='reading'
  join ebook.courses c on c.id=m.course_id join library.versions v on v.id=c.library_version_id and v.kind='reading'`;
export async function listMaterials(courseId?: string) {
  const result = await query(`${materialSelect}${courseId ? " where m.course_id=$1" : ""} order by m.sort_order,m.created_at`, courseId ? [courseId] : []);
  return result.rows.map(material);
}
async function registerFile(client: PoolClient, fileName: string, description: Awaited<ReturnType<typeof describePrivatePdf>>) {
  const result = await client.query(`insert into library.files(id,kind,storage_key,file_name,byte_size,sha256)
    values($1,'reading',$2,$3,$4,$5) on conflict(storage_key) do nothing returning id`,
  [id("asset"),description.storageKey,fileName,description.byteSize,description.sha256]);
  if (result.rows.length) return result.rows[0].id as string;
  const existing = await client.query("select id,sha256,byte_size from library.files where storage_key=$1 and kind='reading'", [description.storageKey]);
  if (existing.rows.length !== 1 || existing.rows[0].sha256 !== description.sha256 || Number(existing.rows[0].byte_size) !== description.byteSize) {
    throw new Error("同一文件标识的内容发生变化，已拒绝覆盖");
  }
  return existing.rows[0].id as string;
}
async function linkFile(client: PoolClient, versionId: string, fileId: string, item: Pick<Material,"id"|"title"|"sortOrder">) {
  await client.query("update library.version_files set is_current=false where version_id=$1 and material_id=$2 and is_current", [versionId,item.id]);
  await client.query(`insert into library.version_files(id,version_id,file_id,kind,material_id,title,sort_order)
    values($1,$2,$3,'reading',$4,$5,$6)`, [id("link"),versionId,fileId,item.id,item.title,item.sortOrder]);
}
export async function createMaterial(input: Omit<Material,"id"|"createdAt">) {
  const description = await describePrivatePdf(input.filePath);
  const item: Material = { ...input, filePath: description.storageKey, id: id("mat"), createdAt: nowIso() };
  await transaction(async (client) => {
    const parent = await client.query("select library_version_id from ebook.courses where id=$1 for update", [input.courseId]);
    if (!parent.rows.length) throw new Error("课程版本不存在");
    const fileId = await registerFile(client, input.fileName, description);
    await client.query(`insert into ebook.materials(id,course_id,title,file_name,sort_order,created_at,library_file_id)
      values($1,$2,$3,$4,$5,$6,$7)`, [item.id,item.courseId,item.title,item.fileName,item.sortOrder,item.createdAt,fileId]);
    await linkFile(client,parent.rows[0].library_version_id,fileId,item);
  });
  return item;
}
export async function updateMaterialFile(materialId: string, input: {fileName:string;filePath:string}) {
  const description = await describePrivatePdf(input.filePath);
  await transaction(async (client) => {
    const selected = await client.query(`select m.*,c.library_version_id from ebook.materials m
      join ebook.courses c on c.id=m.course_id where m.id=$1 for update of m,c`, [materialId]);
    if (!selected.rows.length) throw new Error("教材章节不存在");
    const old = selected.rows[0];
    const fileId = await registerFile(client,input.fileName,description);
    await client.query("update ebook.materials set file_name=$2,library_file_id=$3 where id=$1", [materialId,input.fileName,fileId]);
    await linkFile(client,old.library_version_id,fileId,{ id:materialId,title:old.title,sortOrder:old.sort_order });
  });
}

async function rawEvents() { return (await query("select * from ebook.events")).rows.map(event); }
async function eventViews(archived: boolean) {
  const [events,courses,students] = await Promise.all([rawEvents(),listCourses(),listEventStudents()]);
  return events.filter((item) => (item.manualStatus === "archived") === archived).map((item) => ({
    ...item,course:courses.find((value) => value.id === item.courseId),studentCount:students.filter((value) => value.eventId === item.id).length,
    computedStatus:eventComputedStatus(item)
  })).sort((a,b) => b.startsAt.localeCompare(a.startsAt));
}
export async function listEvents() { return eventViews(false); }
export async function listArchivedEvents() { return eventViews(true); }
export async function archiveExpiredEvents() {
  const result = await query("update ebook.events set manual_status='archived' where manual_status<>'archived' and ends_at < now()");
  return result.rowCount || 0;
}
export async function deleteArchivedEvents() {
  return transaction(async (client) => {
    const result = await client.query("delete from ebook.events where manual_status='archived'");
    return result.rowCount || 0;
  });
}
async function assertUniqueEventTitle(title: string, exceptId?: string) {
  const result = await query("select 1 from ebook.events where btrim(title)=$1 and ($2::text is null or id<>$2) limit 1", [title.trim(),exceptId || null]);
  if (result.rows.length) throw new Error("课程事件名称已存在，请使用唯一的课程事件名称。");
}
export async function createEvent(input: Omit<CourseEvent,"id"|"createdAt"|"manualStatus">) {
  await assertUniqueEventTitle(input.title);
  const item: CourseEvent = { ...input,id:id("event"),manualStatus:"active",createdAt:nowIso() };
  await query(`insert into ebook.events(id,course_id,title,city,venue,starts_at,ends_at,password,manual_status,created_at)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [item.id,item.courseId,item.title,item.city,item.venue,item.startsAt,item.endsAt,item.password,item.manualStatus,item.createdAt]);
  return item;
}
export async function updateEvent(eventId:string,input:Omit<CourseEvent,"id"|"createdAt"|"manualStatus">) {
  await assertUniqueEventTitle(input.title,eventId);
  await query(`update ebook.events set course_id=$2,title=$3,city=$4,venue=$5,starts_at=$6,ends_at=$7,password=$8 where id=$1`,
  [eventId,input.courseId,input.title,input.city,input.venue,input.startsAt,input.endsAt,input.password]);
}
export async function setEventStatus(eventId:string,manualStatus:CourseEvent["manualStatus"]) {
  await query("update ebook.events set manual_status=$2 where id=$1", [eventId,manualStatus]);
}
export async function listEventStudents(eventId?:string) {
  const result = await query(`select * from ebook.event_students${eventId ? " where event_id=$1" : ""} order by created_at desc`, eventId ? [eventId] : []);
  return result.rows.map(student);
}
export async function replaceEventStudents(eventId:string,students:Array<{phone:string;name?:string;note?:string}>) {
  const rows:EventStudent[] = students.map((item) => ({id:id("stu"),eventId,phone:item.phone,name:item.name || null,note:item.note || null,createdAt:nowIso()}));
  await transaction(async (client) => {
    const selected = await client.query("select id from ebook.events where id=$1 for update", [eventId]);
    if (!selected.rows.length) throw new Error("课程事件不存在");
    await client.query("delete from ebook.event_students where event_id=$1", [eventId]);
    for (const row of rows) await client.query(`insert into ebook.event_students(id,event_id,phone,name,note,created_at) values($1,$2,$3,$4,$5,$6)`,
    [row.id,row.eventId,row.phone,row.name,row.note,row.createdAt]);
  });
  return rows;
}
export async function findStudentEvents(phone:string,password:string) {
  const result = await query(`select e.* from ebook.events e join ebook.event_students s on s.event_id=e.id
    where s.phone=$1 and e.password=$2`, [phone,password]);
  return result.rows.map(event).filter((item) => eventComputedStatus(item) === "active");
}
export async function getStudentContext(phone:string,eventId:string) {
  const result = await query(`select e.* from ebook.events e join ebook.event_students s on s.event_id=e.id
    where s.phone=$1 and e.id=$2`, [phone,eventId]);
  if (!result.rows.length) return null;
  const selected = event(result.rows[0]);
  if (eventComputedStatus(selected) !== "active") return null;
  const [courses,materials] = await Promise.all([query("select * from ebook.courses where id=$1",[selected.courseId]),listMaterials(selected.courseId)]);
  return {phone,event:selected,course:courses.rows.length ? course(courses.rows[0]) : undefined,materials};
}
export async function getMaterialForStudent(phone:string,eventId:string,materialId:string) {
  const context = await getStudentContext(phone,eventId);
  if (!context) return null;
  const item = context.materials.find((value) => value.id === materialId);
  return item ? {context,material:item} : null;
}
export async function logAccess(input:Omit<AccessLog,"id"|"createdAt">) {
  const item:AccessLog = {id:id("log"),createdAt:nowIso(),...input};
  await query(`insert into ebook.access_logs(id,event_id,phone,session_id,material_id,action,ip,user_agent,created_at)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [item.id,item.eventId,item.phone,item.sessionId,item.materialId,item.action,item.ip,item.userAgent,item.createdAt]);
  return item;
}
export async function setActiveStudentSession(input:{eventId:string;phone:string;sessionId:string}) {
  const row = {id:id("sess"),...input,createdAt:nowIso()};
  const result = await query(`insert into ebook.student_sessions(id,event_id,phone,session_id,created_at) values($1,$2,$3,$4,$5)
    on conflict(event_id,phone) do update set session_id=excluded.session_id,created_at=excluded.created_at returning *`,
  [row.id,row.eventId,row.phone,row.sessionId,row.createdAt]);
  const saved = result.rows[0];
  return {id:saved.id,eventId:saved.event_id,phone:saved.phone,sessionId:saved.session_id,createdAt:iso(saved.created_at)};
}
export async function isActiveStudentSession(input:{eventId:string;phone:string;sessionId:string}) {
  return (await query("select 1 from ebook.student_sessions where event_id=$1 and phone=$2 and session_id=$3",[input.eventId,input.phone,input.sessionId])).rows.length > 0;
}
export async function listLogs(eventId?:string) {
  const result = await query(`select * from ebook.access_logs${eventId ? " where event_id=$1" : ""} order by created_at desc limit 200`,eventId ? [eventId] : []);
  return result.rows.map((row):AccessLog => ({id:row.id,eventId:row.event_id,phone:row.phone,sessionId:row.session_id,
    materialId:row.material_id,action:row.action,ip:row.ip,userAgent:row.user_agent,createdAt:iso(row.created_at)}));
}
