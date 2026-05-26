import ExcelJS from "exceljs";
import { jsonError, requireAdmin } from "@/lib/http";
import { listArchivedEvents } from "@/lib/store";

export async function GET() {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const events = await listArchivedEvents();
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("归档课程事件");
    sheet.columns = [
      { header: "课程事件", key: "title", width: 24 },
      { header: "课程代号", key: "courseCode", width: 14 },
      { header: "课程名称", key: "courseTitle", width: 42 },
      { header: "教材版本", key: "courseVersion", width: 14 },
      { header: "城市", key: "city", width: 12 },
      { header: "固定密码", key: "password", width: 14 },
      { header: "开始时间", key: "startsAt", width: 24 },
      { header: "结束时间", key: "endsAt", width: 24 },
      { header: "学员数", key: "studentCount", width: 10 }
    ];
    sheet.getRow(1).font = { bold: true };
    events.forEach((event) => {
      sheet.addRow({
        title: event.title,
        courseCode: event.course?.courseCode || "",
        courseTitle: event.course?.title || "",
        courseVersion: event.course?.version || "",
        city: event.city || "",
        password: event.password,
        startsAt: new Date(event.startsAt).toLocaleString("zh-CN"),
        endsAt: new Date(event.endsAt).toLocaleString("zh-CN"),
        studentCount: event.studentCount
      });
    });

    const buffer = await workbook.xlsx.writeBuffer();
    const fileName = encodeURIComponent(`归档课程事件_${new Date().toISOString().slice(0, 10)}.xlsx`);
    return new Response(buffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename*=UTF-8''${fileName}`
      }
    });
  } catch (error) {
    return jsonError(error);
  }
}
