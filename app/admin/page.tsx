"use client";

import { FormEvent, useEffect, useState } from "react";

type Course = { id: string; courseCode: string; title: string; version: string; days?: number | null; price?: number | null; description?: string; materials: Material[] };
type CatalogCourse = { code: string; title: string; days: number; price: number | null; isActive: boolean; updatedAt?: string };
type Material = { id: string; title: string; fileName: string; sortOrder: number };
type EventItem = {
  id: string;
  courseId: string;
  title: string;
  city?: string;
  venue?: string;
  startsAt: string;
  endsAt: string;
  password: string;
  manualStatus: string;
  computedStatus: string;
  studentCount: number;
  course?: { courseCode: string; title: string; version: string };
};
type LogItem = { id: string; phone: string; action: string; materialId?: string; createdAt: string; ip?: string };
type StudentItem = { id: string; phone: string; name?: string };
type StudentView = StudentItem & { lastAction?: string; lastAccessAt?: string; lastIp?: string };
type CourseUploadResult = {
  course: Omit<Course, "materials">;
  materials: Material[];
  overwritten?: number;
  skipped?: number;
};
type EventSaveResult = {
  event?: Omit<EventItem, "computedStatus" | "studentCount" | "course">;
};
type StudentImportResult = {
  count: number;
  invalid: string[];
  students?: StudentItem[];
};
type SaveFilePicker = (options: {
  suggestedName: string;
  types: Array<{ description: string; accept: Record<string, string[]> }>;
}) => Promise<{
  createWritable: () => Promise<{
    write: (data: Blob) => Promise<void>;
    close: () => Promise<void>;
  }>;
}>;
const courseVersionPattern = /^\d{2}\.\d{2}\.\d{2}$/;

async function readJsonResponse<T>(response: Response): Promise<T | null> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export default function AdminPage() {
  const [password, setPassword] = useState("");
  const [authed, setAuthed] = useState(false);
  const [tab, setTab] = useState<"materials" | "catalog" | "events" | "archives">("catalog");
  const [courseCode, setCourseCode] = useState("");
  const [version, setVersion] = useState("");
  const [catalogMatches, setCatalogMatches] = useState<CatalogCourse[]>([]);
  const [catalogCourses, setCatalogCourses] = useState<CatalogCourse[]>([]);
  const [catalogQuery, setCatalogQuery] = useState("");
  const [catalogCode, setCatalogCode] = useState("");
  const [catalogTitle, setCatalogTitle] = useState("");
  const [catalogDays, setCatalogDays] = useState("");
  const [catalogPrice, setCatalogPrice] = useState("");
  const [catalogActive, setCatalogActive] = useState(true);
  const [editingCatalogCode, setEditingCatalogCode] = useState("");
  const [catalogBusy, setCatalogBusy] = useState(false);
  const [selectedFileCount, setSelectedFileCount] = useState(0);
  const [selectedFileNames, setSelectedFileNames] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [courses, setCourses] = useState<Course[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [archivedEvents, setArchivedEvents] = useState<EventItem[]>([]);
  const [logs, setLogs] = useState<LogItem[]>([]);
  const [students, setStudents] = useState<StudentItem[]>([]);
  const [message, setMessage] = useState("");
  const [selectedEvent, setSelectedEvent] = useState("");
  const [eventTitle, setEventTitle] = useState("");
  const [editingEventId, setEditingEventId] = useState("");
  const [eventCourseId, setEventCourseId] = useState("");
  const [eventCity, setEventCity] = useState("");
  const [eventStartDate, setEventStartDate] = useState(todayValue());
  const [eventEndDate, setEventEndDate] = useState("");
  const [eventPassword, setEventPassword] = useState("");

  async function refreshStudentsForEvent(eventId: string) {
    if (!eventId) {
      setStudents([]);
      setLogs([]);
      return;
    }
    const [studentRes, logRes] = await Promise.all([
      fetch(`/api/admin/events/${eventId}/students`, { cache: "no-store" }),
      fetch(`/api/admin/logs?eventId=${encodeURIComponent(eventId)}`, { cache: "no-store" })
    ]);
    setStudents(studentRes.ok ? (await studentRes.json()).students || [] : []);
    setLogs(logRes.ok ? (await logRes.json()).logs || [] : []);
  }

  async function refresh(nextSelectedEvent?: string) {
    try {
      const [courseRes, catalogRes, eventRes, archivedEventRes, logRes] = await Promise.all([
        fetch("/api/admin/courses", { cache: "no-store" }),
        fetch("/api/admin/catalog", { cache: "no-store" }),
        fetch("/api/admin/events", { cache: "no-store" }),
        fetch("/api/admin/events?status=archived", { cache: "no-store" }),
        fetch("/api/admin/logs", { cache: "no-store" })
      ]);
      if ([courseRes, catalogRes, eventRes, archivedEventRes, logRes].some((response) => response.status === 401)) {
        setAuthed(false);
        return;
      }
      const courseData = await readJsonResponse<{ courses?: Course[]; error?: string }>(courseRes);
      const catalogData = await readJsonResponse<{ courses?: CatalogCourse[]; error?: string }>(catalogRes);
      const eventData = await readJsonResponse<{ events?: EventItem[]; error?: string }>(eventRes);
      const archivedEventData = await readJsonResponse<{ events?: EventItem[]; error?: string }>(archivedEventRes);
      const logData = await readJsonResponse<{ logs?: LogItem[]; error?: string }>(logRes);
      if (!courseRes.ok || !eventRes.ok || !archivedEventRes.ok || !courseData || !eventData || !archivedEventData) {
        setAuthed(true);
        setMessage(courseData?.error || eventData?.error || archivedEventData?.error || "后台数据加载失败，请稍后重试");
        return;
      }
      setAuthed(true);
      setCourses(courseData.courses || []);
      if (catalogRes.ok && catalogData) setCatalogCourses(catalogData.courses || []);
      else setMessage(catalogData?.error || "课程库加载失败，请确认数据库升级脚本已执行");
      const currentEvents = eventData.events || [];
      setEvents(currentEvents);
      setArchivedEvents(archivedEventData.events || []);
      const requestedSelectedEvent = nextSelectedEvent || selectedEvent;
      const currentSelectedEvent = currentEvents.some((event) => event.id === requestedSelectedEvent)
        ? requestedSelectedEvent
        : currentEvents[0]?.id || "";
      setSelectedEvent(currentSelectedEvent);
      if (currentSelectedEvent) {
        await refreshStudentsForEvent(currentSelectedEvent);
      } else {
        setLogs(logData?.logs || []);
        setStudents([]);
      }
    } catch {
      setMessage("后台数据连接失败，请检查本地服务或数据库配置");
    }
  }

  useEffect(() => {
    refresh();
    // Only run the initial auth/data check once when the admin page mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!authed || !selectedEvent) {
      setStudents([]);
      setLogs([]);
      return;
    }
    refreshStudentsForEvent(selectedEvent);
  }, [authed, selectedEvent]);

  useEffect(() => {
    if (!authed) return;
    const timer = window.setTimeout(async () => {
      const response = await fetch(`/api/admin/courses?lookup=${encodeURIComponent(courseCode)}`, { cache: "no-store" });
      if (response.ok) setCatalogMatches((await response.json()).courses);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [courseCode, authed]);

  const eventCourseOptions = courses.filter((course) => {
    const eventCode = normalizeEventCode(eventTitle);
    if (!eventCode) return false;
    return eventCode.startsWith(normalizeEventCode(course.courseCode));
  });

  const selectedEventCourse = courses.find((course) => course.id === eventCourseId);
  const computedEventEnd = selectedEventCourse ? endDateValue(eventStartDate, Number(selectedEventCourse.days || 0)) : "";
  const courseVersionValid = courseVersionPattern.test(version.trim());
  const normalizedCatalogQuery = catalogQuery.trim().toLocaleLowerCase("zh-CN");
  const filteredCatalogCourses = normalizedCatalogQuery
    ? catalogCourses.filter((course) =>
        `${course.code} ${course.title}`.toLocaleLowerCase("zh-CN").includes(normalizedCatalogQuery)
      )
    : catalogCourses;
  const studentViews: StudentView[] = students.map((student) => {
    const latest = logs.find((log) => log.phone === student.phone);
    return {
      ...student,
      lastAction: latest?.action,
      lastAccessAt: latest?.createdAt,
      lastIp: latest?.ip
    };
  });

  useEffect(() => {
    setEventEndDate(computedEventEnd);
  }, [computedEventEnd]);

  useEffect(() => {
    if (!eventCourseOptions.some((course) => course.id === eventCourseId)) {
      setEventCourseId(eventCourseOptions[0]?.id || "");
    }
  }, [eventCourseOptions, eventCourseId]);

  function changeCourseCode(value: string) {
    if (value !== courseCode) {
      setVersion("");
    }
    setCourseCode(value);
  }

  function normalizeEventCode(value: string) {
    return value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  }

  function todayValue() {
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
    return local.toISOString().slice(0, 10);
  }

  function endDateValue(startDate: string, days: number) {
    if (!startDate || !days) return "";
    const date = new Date(`${startDate}T00:00:00`);
    date.setDate(date.getDate() + days + 7);
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return local.toISOString().slice(0, 10);
  }

  function dateValueFromIso(value: string) {
    const date = new Date(value);
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return local.toISOString().slice(0, 10);
  }

  function randomPassword() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
    let value = "";
    crypto.getRandomValues(new Uint32Array(8)).forEach((item) => {
      value += chars[item % chars.length];
    });
    setEventPassword(value);
  }

  async function adminLogin(event: FormEvent) {
    event.preventDefault();
    const response = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password })
    });
    if (!response.ok) {
      setMessage("后台密码不正确");
      return;
    }
    setMessage("");
    await refresh();
  }

  async function uploadCourseMaterials(form: FormEvent<HTMLFormElement>) {
    form.preventDefault();
    if (uploading) return;
    const formElement = form.currentTarget;
    const data = new FormData(formElement);
    data.set("courseCode", courseCode);
    data.set("version", version);
    const fileInput = formElement.elements.namedItem("files") as HTMLInputElement | null;
    const paths = Array.from(fileInput?.files || []).map((file) => {
      const relativePath = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
      return relativePath || file.name;
    });
    const currentCourse = courses.find((course) => course.courseCode === catalogMatches[0]?.code && course.version === version);
    const existingMaterialTitles = new Set(currentCourse?.materials.map((material) => material.title) || []);
    const selectedTitles = paths.map((item) => titleFromSelectedPath(item)).filter(Boolean);
    const duplicateTitles = selectedTitles.filter((title) => existingMaterialTitles.has(title));
    if (duplicateTitles.length) {
      const ok = window.confirm(`检测到 ${duplicateTitles.length} 个同名 PDF 章节，是否覆盖？\n${duplicateTitles.slice(0, 8).join("\n")}`);
      if (!ok) return;
      data.set("overwrite", "true");
    }
    data.set("paths", JSON.stringify(paths));
    setUploading(true);
    try {
      const response = await fetch("/api/admin/course-upload", { method: "POST", body: data });
      const result = await response.json();
      setMessage(
        response.ok
          ? `已新增 ${result.materials.length} 个 PDF，覆盖 ${result.overwritten || 0} 个，跳过重复 ${result.skipped || 0} 个`
          : result.error || "上传失败"
      );
      if (response.ok) {
        const uploadResult = result as CourseUploadResult;
        setCourses((items) => {
          const existing = items.find((item) => item.id === uploadResult.course.id);
          if (!existing) {
            return [{ ...uploadResult.course, materials: uploadResult.materials || [] }, ...items];
          }
          return items.map((item) =>
            item.id === uploadResult.course.id
              ? {
                  ...item,
                  ...uploadResult.course,
                  materials: mergeMaterials(item.materials, uploadResult.materials || [])
                }
              : item
          );
        });
        formElement.reset();
        setCourseCode("");
        setVersion("");
        setCatalogMatches([]);
        setSelectedFileCount(0);
        setSelectedFileNames([]);
      }
    } finally {
      setUploading(false);
    }
    await refresh();
  }

  function mergeMaterials(existing: Material[], incoming: Material[]) {
    const byId = new Map(existing.map((material) => [material.id, material]));
    incoming.forEach((material) => byId.set(material.id, material));
    return [...byId.values()].sort((a, b) => a.sortOrder - b.sortOrder);
  }

  function selectCourse(course: Course) {
    setCourseCode(course.courseCode);
    setVersion(course.version || "");
    setCatalogMatches([
      {
        code: course.courseCode,
        title: course.title,
        days: Number(course.days || 0),
        price: course.price ?? null,
        isActive: true
      }
    ]);
    setMessage("已选中课程，可继续上传课件");
  }

  function titleFromSelectedPath(filePath: string) {
    const parts = filePath.replace(/\\/g, "/").split("/");
    const name = parts[parts.length - 1] || "";
    return name.replace(/\.pdf$/i, "");
  }

  async function deleteCourseVersion(course: Course) {
    const ok = window.confirm(`确定删除课程版本：${course.courseCode}｜${course.title}｜${course.version}？`);
    if (!ok) return;
    const response = await fetch(`/api/admin/courses?id=${encodeURIComponent(course.id)}`, { method: "DELETE" });
    const result = await response.json();
    setMessage(response.ok ? "课程版本已删除" : result.error || "删除失败");
    await refresh();
  }

  function resetCatalogForm() {
    setCatalogCode("");
    setCatalogTitle("");
    setCatalogDays("");
    setCatalogPrice("");
    setCatalogActive(true);
    setEditingCatalogCode("");
  }

  function editCatalogCourse(course: CatalogCourse) {
    setCatalogCode(course.code);
    setCatalogTitle(course.title);
    setCatalogDays(String(course.days));
    setCatalogPrice(course.price === null ? "" : String(course.price));
    setCatalogActive(course.isActive);
    setEditingCatalogCode(course.code);
    setMessage(`正在修改课程 ${course.code}`);
  }

  async function saveCatalog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (catalogBusy) return;
    setCatalogBusy(true);
    try {
      const response = await fetch("/api/admin/catalog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: catalogCode,
          title: catalogTitle,
          days: Number(catalogDays),
          price: catalogPrice.trim() === "" ? null : Number(catalogPrice),
          isActive: catalogActive
        })
      });
      const result = await response.json();
      setMessage(response.ok ? (editingCatalogCode ? "课程资料已更新" : "新课程已创建") : result.error || "保存失败");
      if (response.ok) {
        resetCatalogForm();
        await refresh();
      }
    } finally {
      setCatalogBusy(false);
    }
  }

  async function toggleCatalogCourse(course: CatalogCourse) {
    const nextActive = !course.isActive;
    const ok = window.confirm(`确定${nextActive ? "启用" : "停用"}课程 ${course.code}｜${course.title}？\n历史教材和课程事件不会被删除。`);
    if (!ok) return;
    const response = await fetch("/api/admin/catalog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...course, isActive: nextActive })
    });
    const result = await response.json();
    setMessage(response.ok ? `课程已${nextActive ? "启用" : "停用"}` : result.error || "操作失败");
    if (response.ok) await refresh();
  }

  async function importCatalog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (catalogBusy) return;
    const form = event.currentTarget;
    const input = form.elements.namedItem("catalogFile") as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return;
    setCatalogBusy(true);
    try {
      const previewData = new FormData();
      previewData.set("file", file);
      const previewResponse = await fetch("/api/admin/catalog/import", { method: "POST", body: previewData });
      const preview = await previewResponse.json();
      if (!previewResponse.ok) {
        setMessage(preview.error || "Excel 解析失败");
        return;
      }
      if (preview.errors?.length) {
        setMessage(`Excel 校验未通过：${preview.errors.slice(0, 5).join("；")}`);
        return;
      }
      const examples = (preview.preview as CatalogCourse[]).slice(0, 5).map((item) => `${item.code}｜${item.title}`).join("\n");
      const skippedNote = preview.skipped?.length ? `\n已自动排除 ${preview.skipped.length} 门 CP 考试课程。` : "";
      const ok = window.confirm(`检测到 ${preview.count} 门有效课程，确认导入并按课程代号新增或更新吗？${skippedNote}\n\n${examples}`);
      if (!ok) return;
      const commitData = new FormData();
      commitData.set("file", file);
      commitData.set("commit", "true");
      const response = await fetch("/api/admin/catalog/import", { method: "POST", body: commitData });
      const result = await response.json();
      setMessage(
        response.ok
          ? `导入完成：新增 ${result.added} 门，更新 ${result.updated} 门${result.skipped?.length ? `，排除 CP 考试 ${result.skipped.length} 门` : ""}`
          : result.error || "导入失败"
      );
      if (response.ok) {
        form.reset();
        await refresh();
      }
    } finally {
      setCatalogBusy(false);
    }
  }

  async function createEvent(form: FormEvent<HTMLFormElement>) {
    form.preventDefault();
    const formElement = form.currentTarget;
    if (editingEventId) {
      const ok = window.confirm("确定保存当前课程事件修改吗？");
      if (!ok) return;
    }
    const payload = {
      id: editingEventId,
      courseId: eventCourseId,
      title: eventTitle,
      city: eventCity,
      startsAt: new Date(`${eventStartDate}T00:00:00`).toISOString(),
      endsAt: new Date(`${eventEndDate}T23:59:59`).toISOString(),
      password: eventPassword
    };
    const response = await fetch("/api/admin/events", {
      method: editingEventId ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const result = await response.json();
    setMessage(response.ok ? (editingEventId ? "课程事件已修改" : "课程事件已创建") : result.error || "保存失败");
    const savedEvent = (result as EventSaveResult).event;
    const nextSelectedEvent = response.ok ? savedEvent?.id || editingEventId || selectedEvent : selectedEvent;
    if (response.ok) {
      setEvents((items) => {
        const nextEvent = buildEventItem(savedEvent || payload, editingEventId);
        if (!nextEvent) return items;
        if (items.some((item) => item.id === nextEvent.id)) {
          return items.map((item) => (item.id === nextEvent.id ? nextEvent : item));
        }
        return [nextEvent, ...items];
      });
      setSelectedEvent(nextSelectedEvent);
      setStudents([]);
      setLogs([]);
      formElement.reset();
      setEventTitle("");
      setEditingEventId("");
      setEventCourseId("");
      setEventCity("");
      setEventStartDate(todayValue());
      setEventEndDate("");
      setEventPassword("");
    }
    await refresh(nextSelectedEvent);
  }

  function buildEventItem(input?: Partial<EventItem>, fallbackId?: string): EventItem | null {
    if (!input?.courseId || !input.title || !input.startsAt || !input.endsAt || !input.password) return null;
    const course = courses.find((item) => item.id === input.courseId);
    return {
      id: input.id || fallbackId || "",
      courseId: input.courseId,
      title: input.title,
      city: input.city,
      venue: input.venue,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      password: input.password,
      manualStatus: input.manualStatus || "active",
      computedStatus: eventComputedStatus(input.startsAt, input.endsAt, input.manualStatus || "active"),
      studentCount: input.studentCount || 0,
      course: course ? { courseCode: course.courseCode, title: course.title, version: course.version } : input.course
    };
  }

  function eventComputedStatus(startsAt: string, endsAt: string, manualStatus: string) {
    const now = Date.now();
    if (manualStatus !== "active") return manualStatus;
    if (now < new Date(startsAt).getTime()) return "not_started";
    if (now > new Date(endsAt).getTime()) return "ended";
    return "active";
  }

  function editEvent(item: EventItem) {
    setEditingEventId(item.id);
    setEventTitle(item.title);
    setEventCourseId(item.courseId);
    setEventCity(item.city || "");
    setEventStartDate(dateValueFromIso(item.startsAt));
    setEventEndDate(dateValueFromIso(item.endsAt));
    setEventPassword(item.password);
    setMessage("已载入课程事件，可在上方查看或修改");
  }

  async function archiveEvent(eventId: string) {
    const ok = window.confirm("确定归档该课程事件吗？归档后不会出现在当前管理后台列表中。");
    if (!ok) return;
    await setStatus(eventId, "archived");
    setMessage("课程事件已归档");
  }

  async function restoreEvent(eventId: string) {
    const ok = window.confirm("确定将该课程事件恢复到当前课程事件列表吗？");
    if (!ok) return;
    await setStatus(eventId, "active");
    setMessage("课程事件已恢复");
  }

  async function autoArchiveExpiredEvents() {
    const response = await fetch("/api/admin/events/archives/auto", { method: "POST" });
    const result = await response.json();
    setMessage(response.ok ? `已自动归档 ${result.count} 个超过有效期的课程事件` : result.error || "自动归档失败");
    await refresh();
  }

  async function exportArchivedEvents() {
    const ok = window.confirm("将导出当前所有已归档课程事件，不能选择时间范围。是否继续？");
    if (!ok) return;
    const fileName = `归档课程事件_${new Date().toISOString().slice(0, 10)}.xlsx`;
    const downloadWithBrowser = () => {
      const url = `/api/admin/events/archives/export?t=${Date.now()}`;
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      link.style.display = "none";
      document.body.appendChild(link);
      link.click();
      link.remove();
    };
    const picker = (window as Window & { showSaveFilePicker?: SaveFilePicker }).showSaveFilePicker;
    if (picker) {
      try {
        const handle = await picker({
          suggestedName: fileName,
          types: [
            {
              description: "Excel 工作簿",
              accept: { "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"] }
            }
          ]
        });
        setMessage("正在生成归档导出文件...");
        const response = await fetch(`/api/admin/events/archives/export?t=${Date.now()}`, { cache: "no-store" });
        if (!response.ok) {
          const result = await response.json();
          setMessage(result.error || "归档导出失败");
          return;
        }
        const fileBytes = await response.arrayBuffer();
        if (fileBytes.byteLength === 0) {
          setMessage("归档导出失败：生成的文件为空");
          return;
        }
        const blob = new Blob([fileBytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        setMessage(`已下载完成：${fileName}`);
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          setMessage("已取消归档导出");
          return;
        }
        downloadWithBrowser();
        setMessage("当前浏览器不允许选择位置保存，已改用默认下载。下载完成后请在浏览器下载记录或默认下载文件夹查看。");
        return;
      }
    }

    downloadWithBrowser();
    setMessage(`已触发下载 ${fileName}，下载完成后请在浏览器下载记录或默认下载文件夹查看。`);
  }

  async function deleteAllArchivedEvents() {
    const ok = window.confirm("确定删除所有已归档课程事件吗？该操作会删除这些归档课程事件及其学员、访问记录和登录会话，但不会删除 PDF 文件，且不能按时间范围选择。");
    if (!ok) return;
    const response = await fetch("/api/admin/events/archives", { method: "DELETE" });
    const result = await response.json();
    setMessage(response.ok ? `已删除 ${result.count} 个已归档课程事件` : result.error || "归档删除失败");
    await refresh();
  }

  async function importStudents(form: FormEvent<HTMLFormElement>) {
    form.preventDefault();
    if (!selectedEvent) return;
    const eventId = selectedEvent;
    const formElement = form.currentTarget;
    const response = await fetch(`/api/admin/events/${eventId}/students`, { method: "POST", body: new FormData(formElement) });
    const result = (await response.json()) as StudentImportResult & { error?: string };
    setMessage(response.ok ? `已导入 ${result.count} 个手机号，异常 ${result.invalid.length} 个` : result.error || "导入失败");
    if (response.ok) {
      formElement.reset();
      setStudents(result.students || []);
      setLogs([]);
      setEvents((items) => items.map((item) => (item.id === eventId ? { ...item, studentCount: result.count } : item)));
    }
  }

  async function clearStudents() {
    if (!selectedEvent) return;
    const eventName = events.find((item) => item.id === selectedEvent)?.title || "当前课程事件";
    const ok = window.confirm(`确定清空「${eventName}」下的全部学员吗？该操作只影响当前课程事件。`);
    if (!ok) return;
    const response = await fetch(`/api/admin/events/${selectedEvent}/students`, { method: "DELETE" });
    const result = await response.json();
    setMessage(response.ok ? "当前课程事件学员已清空" : result.error || "清空失败");
    if (response.ok) {
      setStudents([]);
      await refresh();
    }
  }

  async function setStatus(eventId: string, manualStatus: string) {
    await fetch(`/api/admin/events/${eventId}/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ manualStatus })
    });
    await refresh();
  }

  if (!authed) {
    return (
      <main className="login-wrap">
        <form className="login-box form-grid" onSubmit={adminLogin}>
          <h1>后台登录</h1>
          <label>
            管理员密码
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          {message ? <p className="error">{message}</p> : null}
          <button type="submit">进入后台</button>
          <p className="muted">本地默认密码为 admin123，可在 .env.local 中修改 ADMIN_PASSWORD。</p>
        </form>
      </main>
    );
  }

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand">电子教材管理后台</div>
        <button className="secondary" onClick={() => fetch("/api/logout", { method: "POST" }).then(() => setAuthed(false))}>
          退出后台
        </button>
      </header>
      <section className="admin-layout">
        <aside className="admin-nav">
          <div className="nav-tabs">
            <button className={tab === "catalog" ? "nav-tab active" : "nav-tab"} onClick={() => setTab("catalog")}>
              课程库管理
            </button>
            <button className={tab === "materials" ? "nav-tab active" : "nav-tab"} onClick={() => setTab("materials")}>
              教材管理
            </button>
            <button className={tab === "events" ? "nav-tab active" : "nav-tab"} onClick={() => setTab("events")}>
              课程事件
            </button>
            <button className={tab === "archives" ? "nav-tab active" : "nav-tab"} onClick={() => setTab("archives")}>
              归档管理
            </button>
          </div>
          <p className="muted">课程：{courses.length}</p>
          <p className="muted">课程库：{catalogCourses.filter((course) => course.isActive).length} 门启用</p>
          <p className="muted">课程事件：{events.length}</p>
          <p className="muted">已归档事件：{archivedEvents.length}</p>
          {message ? <p className="ok">{message}</p> : null}
        </aside>
        <div className="admin-main">
          {tab === "materials" ? (
          <section className="panel">
            <h2>教材管理</h2>
            <form className="grid-2" onSubmit={uploadCourseMaterials}>
              <label>
                课程代号
                <input value={courseCode} onChange={(event) => changeCourseCode(event.target.value)} required placeholder="例如：A7811" />
              </label>
              <label>
                版本
                <input
                  value={version}
                  onChange={(event) => setVersion(event.target.value)}
                  required
                  inputMode="numeric"
                  pattern="\d{2}\.\d{2}\.\d{2}"
                  title="版本格式必须为 00.00.00，例如 19.00.00"
                  placeholder="例如：19.00.00"
                />
              </label>
              <div className="lookup-result">
                <div className="muted">课程名称</div>
                <strong>{catalogMatches[0]?.title || "输入课程代号后自动带出"}</strong>
              </div>
              <div className="lookup-result">
                <div className="muted">天数 / 价格</div>
                <strong>
                  {catalogMatches[0] ? `${catalogMatches[0].days} 天 ｜ ${catalogMatches[0].price ?? "-"} 元/人` : "-"}
                </strong>
              </div>
              <label>
                PDF 文件
                <input
                  name="files"
                  type="file"
                  accept="application/pdf"
                  multiple
                  required
                  onChange={(event) => {
                    const files = Array.from(event.currentTarget.files || []);
                    setSelectedFileCount(files.length);
                    setSelectedFileNames(
                      files.slice(0, 5).map((file) => {
                        const relativePath = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
                        return relativePath || file.name;
                      })
                    );
                  }}
                />
              </label>
              <div className="lookup-result">
                <div className="muted">上传规则</div>
                <strong>
                  {selectedFileCount
                    ? `已选择 ${selectedFileCount} 个文件：${selectedFileNames.join("、")}${selectedFileCount > selectedFileNames.length ? "..." : ""}`
                    : "可以从课件文件夹中一次选择单个或多个 PDF；同名章节会提示是否覆盖"}
                </strong>
              </div>
              <button type="submit" disabled={!catalogMatches[0] || !courseVersionValid || selectedFileCount === 0 || uploading}>
                {uploading ? "正在上传..." : "创建课程并上传课件"}
              </button>
            </form>
            <table className="table">
              <thead>
                <tr>
                  <th className="course-col">课程</th>
                  <th className="version-col">版本</th>
                  <th className="days-col">天数</th>
                  <th className="price-col">价格</th>
                  <th className="count-col">课件数量</th>
                  <th>章节标题</th>
                  <th className="action-col">操作</th>
                </tr>
              </thead>
              <tbody>
                {courses.map((course) => (
                  <tr className="clickable-row" key={course.id} onClick={() => selectCourse(course)} title="点击后回填到上方继续上传课件">
                    <td>{course.courseCode}｜{course.title}</td>
                    <td>{course.version || "-"}</td>
                    <td>{course.days ?? "-"}</td>
                    <td>{course.price ?? "-"}</td>
                    <td>{course.materials.length}</td>
                    <td>{course.materials.map((material) => material.title).join("、") || "暂无"}</td>
                    <td>
                      <button
                        className="danger"
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          deleteCourseVersion(course);
                        }}
                      >
                        删除
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          ) : null}

          {tab === "catalog" ? (
          <>
          <section className="panel">
            <h2>{editingCatalogCode ? "修改课程资料" : "新建课程"}</h2>
            <p className="muted">课程库资料用于创建新的教材版本；修改这里不会改变已经创建的历史教材和课程事件。</p>
            <form className="grid-2" onSubmit={saveCatalog}>
              <label>
                课程代号
                <input value={catalogCode} onChange={(event) => setCatalogCode(event.target.value)} disabled={Boolean(editingCatalogCode)} required placeholder="例如：A7811" />
              </label>
              <label>
                课程名称
                <input value={catalogTitle} onChange={(event) => setCatalogTitle(event.target.value)} required />
              </label>
              <label>
                课程天数
                <input type="number" min="0.5" step="0.5" value={catalogDays} onChange={(event) => setCatalogDays(event.target.value)} required />
              </label>
              <label>
                课程价格（元/人，可不填）
                <input type="number" min="0" step="0.01" value={catalogPrice} onChange={(event) => setCatalogPrice(event.target.value)} />
              </label>
              <label className="checkbox-label">
                <input type="checkbox" checked={catalogActive} onChange={(event) => setCatalogActive(event.target.checked)} />
                启用该课程
              </label>
              <div className="inline-action">
                <button type="submit" disabled={catalogBusy}>{catalogBusy ? "正在保存..." : editingCatalogCode ? "保存修改" : "新建课程"}</button>
                {editingCatalogCode ? <button className="secondary" type="button" onClick={resetCatalogForm}>取消修改</button> : null}
              </div>
            </form>
          </section>

          <section className="panel">
            <h2>Excel 批量更新</h2>
            <p className="muted">请使用后台下载的标准模板；按课程代号新增或更新，CP 结尾的考试课程自动排除，表中未出现的旧课程不会被删除。上传后会先校验并预览。</p>
            <form className="import-row" onSubmit={importCatalog}>
              <input name="catalogFile" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required />
              <button type="submit" disabled={catalogBusy}>{catalogBusy ? "正在处理..." : "校验并导入 Excel"}</button>
              <a className="button-link" href="/api/admin/catalog/template">下载 Excel 模板</a>
            </form>
          </section>

          <section className="panel">
            <h2>课程库</h2>
            <div className="catalog-search">
              <label>
                检索课程
                <input
                  type="text"
                  value={catalogQuery}
                  onInput={(event) => setCatalogQuery(event.currentTarget.value)}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="输入课程代号或课程名称"
                />
              </label>
              <span className="muted">
                显示 {filteredCatalogCourses.length} / {catalogCourses.length} 门课程
              </span>
              {catalogQuery ? (
                <button className="secondary compact" type="button" onClick={() => setCatalogQuery("")}>
                  清空检索
                </button>
              ) : null}
            </div>
            <table className="table">
              <thead>
                <tr>
                  <th>课程代号</th>
                  <th>课程名称</th>
                  <th>天数</th>
                  <th>价格</th>
                  <th>状态</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {filteredCatalogCourses.map((course) => (
                  <tr key={course.code} className={course.isActive ? "" : "inactive-row"}>
                    <td>{course.code}</td>
                    <td>{course.title}</td>
                    <td>{course.days}</td>
                    <td>{course.price ?? "-"}</td>
                    <td>{course.isActive ? "启用" : "停用"}</td>
                    <td className="catalog-actions">
                      <button className="secondary compact" type="button" onClick={() => editCatalogCourse(course)}>修改</button>
                      <button className={course.isActive ? "danger compact" : "secondary compact"} type="button" onClick={() => toggleCatalogCourse(course)}>
                        {course.isActive ? "停用" : "启用"}
                      </button>
                    </td>
                  </tr>
                ))}
                {!filteredCatalogCourses.length ? (
                  <tr>
                    <td className="empty-table" colSpan={6}>没有找到匹配的课程</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </section>
          </>
          ) : null}

          {tab === "events" ? (
          <>
          <section className="panel">
            <h2>课程事件管理</h2>
            <form className="grid-2" onSubmit={createEvent}>
              <label>
                课程事件名称
                <input value={eventTitle} onChange={(event) => setEventTitle(event.target.value)} required placeholder="例如：A7811260715BJ" />
              </label>
              <label>
                课程教材
                <select value={eventCourseId} onChange={(event) => setEventCourseId(event.target.value)} required>
                  <option value="">根据课程事件名称自动过滤</option>
                  {eventCourseOptions.map((course) => (
                    <option key={course.id} value={course.id}>
                      {course.courseCode}｜{course.title}｜{course.version || "未标版本"}｜{course.materials.length} 个课件
                    </option>
                  ))}
                </select>
              </label>
              <label>
                城市
                <select value={eventCity} onChange={(event) => setEventCity(event.target.value)} required>
                  <option value="">请选择城市</option>
                  {["北京", "上海", "沈阳", "成都", "武汉", "广州"].map((city) => (
                    <option key={city} value={city}>
                      {city}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                开始日期
                <input value={eventStartDate} onChange={(event) => setEventStartDate(event.target.value)} type="date" required />
              </label>
              <label>
                结束日期
                <input value={eventEndDate} onChange={(event) => setEventEndDate(event.target.value)} type="date" required />
              </label>
              <label>
                固定密码
                <div className="inline-action">
                  <input value={eventPassword} onChange={(event) => setEventPassword(event.target.value)} required minLength={8} />
                  <button className="secondary compact" type="button" onClick={randomPassword}>
                    生成
                  </button>
                </div>
              </label>
              <button type="submit" disabled={!eventTitle || !eventCourseId || !eventEndDate || eventPassword.length < 8}>
                {editingEventId ? "保存课程事件修改" : "创建课程事件"}
              </button>
            </form>
            <table className="table">
              <thead>
                <tr>
                  <th>课程事件</th>
                  <th>课程</th>
                  <th>教材版本</th>
                  <th>固定密码</th>
                  <th>有效期</th>
                  <th>学员</th>
                  <th>状态</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {events.map((item) => (
                  <tr key={item.id}>
                    <td>{item.title}</td>
                    <td>{item.course?.title}</td>
                    <td>{item.course?.version || "-"}</td>
                    <td>{item.password}</td>
                    <td>
                      {new Date(item.startsAt).toLocaleString()} 至 {new Date(item.endsAt).toLocaleString()}
                    </td>
                    <td>{item.studentCount}</td>
                    <td>
                      <span className="status">{item.computedStatus}</span>
                    </td>
                    <td>
                      <button className="secondary" onClick={() => editEvent(item)}>
                        查看/修改
                      </button>{" "}
                      <button className="danger" onClick={() => archiveEvent(item.id)}>
                        归档
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="panel">
            <h2>按课程事件导入学员</h2>
            <form className="grid-2" onSubmit={importStudents}>
              <label>
                课程事件
                <select value={selectedEvent} onChange={(event) => setSelectedEvent(event.target.value)}>
                  {events.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Excel 文件
                <input name="file" type="file" accept=".xlsx" required />
              </label>
              <div className="split-actions">
                <button type="submit">导入并替换该课程事件学员</button>
                <button className="danger" type="button" onClick={clearStudents} disabled={!selectedEvent || students.length === 0}>
                  清空学员
                </button>
              </div>
            </form>
            <p className="muted">请上传标准课程信息表；系统按列名读取“学员姓名”和“参培人员手机”。导入只影响当前选中的课程事件。</p>
            <table className="table">
              <thead>
                <tr>
                  <th>学员姓名</th>
                  <th>手机号</th>
                  <th>最近访问时间</th>
                  <th>最近动作</th>
                  <th>IP</th>
                </tr>
              </thead>
              <tbody>
                {studentViews.map((student) => (
                  <tr key={student.id}>
                    <td>{student.name || "-"}</td>
                    <td>{student.phone}</td>
                    <td>{student.lastAccessAt ? new Date(student.lastAccessAt).toLocaleString() : "-"}</td>
                    <td>{student.lastAction || "-"}</td>
                    <td>{student.lastIp || "-"}</td>
                  </tr>
                ))}
                {!studentViews.length ? (
                  <tr>
                    <td colSpan={5} className="muted">
                      当前课程事件暂无学员
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </section>
          </>
          ) : null}

          {tab === "archives" ? (
          <section className="panel">
            <h2>归档管理</h2>
            <div className="archive-actions">
              <button type="button" onClick={autoArchiveExpiredEvents}>
                自动归档
              </button>
              <button className="secondary" type="button" onClick={exportArchivedEvents} disabled={archivedEvents.length === 0}>
                归档导出
              </button>
              <button className="danger" type="button" onClick={deleteAllArchivedEvents} disabled={archivedEvents.length === 0}>
                删除归档
              </button>
            </div>
            <table className="table">
              <thead>
                <tr>
                  <th>课程事件</th>
                  <th>课程</th>
                  <th>教材版本</th>
                  <th>固定密码</th>
                  <th>有效期</th>
                  <th>学员</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {archivedEvents.map((item) => (
                  <tr key={item.id}>
                    <td>{item.title}</td>
                    <td>{item.course?.title}</td>
                    <td>{item.course?.version || "-"}</td>
                    <td>{item.password}</td>
                    <td>
                      {new Date(item.startsAt).toLocaleString()} 至 {new Date(item.endsAt).toLocaleString()}
                    </td>
                    <td>{item.studentCount}</td>
                    <td>
                      <button className="secondary" onClick={() => restoreEvent(item.id)}>
                        恢复
                      </button>
                    </td>
                  </tr>
                ))}
                {!archivedEvents.length ? (
                  <tr>
                    <td colSpan={7} className="muted">
                      暂无已归档课程事件
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </section>
          ) : null}
        </div>
      </section>
    </main>
  );
}
