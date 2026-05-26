import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { jsonError, requireAdmin } from "@/lib/http";
import { listEventStudents, replaceEventStudents } from "@/lib/store";
import { isValidPhone, normalizePhone } from "@/lib/utils";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  const { id } = await params;
  return NextResponse.json({ students: await listEventStudents(id) });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const { id } = await params;
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new Error("请选择 Excel 文件");

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(await file.arrayBuffer()) as unknown as ExcelJS.Buffer);
    const sheet = workbook.worksheets[0];
    if (!sheet) throw new Error("Excel 中没有可读取的工作表");

    const byPhone = new Map<string, { phone: string; name?: string }>();
    const invalid: string[] = [];
    const headers = new Map<string, number>();
    sheet.getRow(1).eachCell((cell, colNumber) => {
      headers.set(String(cell.value || "").trim(), colNumber);
    });
    const nameCol = headers.get("学员姓名");
    const phoneCol = headers.get("参培人员手机");
    if (!nameCol || !phoneCol) {
      throw new Error("Excel 第一行必须包含“学员姓名”和“参培人员手机”列");
    }

    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const name = String(row.getCell(nameCol).value || "").trim();
      const rawPhone = String(row.getCell(phoneCol).value || "").trim();
      const phone = normalizePhone(rawPhone);
      if (!rawPhone && !name) return;
      if (!isValidPhone(phone)) {
        if (rawPhone) invalid.push(rawPhone);
        return;
      }
      byPhone.set(phone, { phone, name: name || undefined });
    });

    const students = await replaceEventStudents(id, [...byPhone.values()]);
    return NextResponse.json({ count: students.length, invalid, students });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const { id } = await params;
    await replaceEventStudents(id, []);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
