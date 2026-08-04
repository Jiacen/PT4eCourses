import ExcelJS from "exceljs";
import JSZip from "jszip";
import { NextResponse } from "next/server";
import { jsonError, requireAdmin } from "@/lib/http";
import { saveCatalogCourses } from "@/lib/store";
import { isExamCourseCode, normalizeCourseCode, type CatalogCourse } from "@/lib/courseCatalog";

type ImportCourse = Omit<CatalogCourse, "updatedAt">;

async function normalizeXlsxForExcelJs(input: Buffer) {
  const zip = await JSZip.loadAsync(input);
  const xmlEntries = Object.values(zip.files).filter((entry) => !entry.dir && entry.name.endsWith(".xml"));
  for (const entry of xmlEntries) {
    let xml = await entry.async("string");
    xml = xml.replace(/(<\/?)(?:x:)/g, "$1");
    if (entry.name.startsWith("xl/worksheets/sheet")) {
      xml = xml.replace(/<tableParts[\s\S]*?<\/tableParts>/g, "");
    }
    zip.file(entry.name, xml);
  }
  const relationshipEntries = Object.values(zip.files).filter(
    (entry) => !entry.dir && entry.name.startsWith("xl/worksheets/_rels/") && entry.name.endsWith(".rels")
  );
  for (const entry of relationshipEntries) {
    const xml = (await entry.async("string")).replace(/<Relationship\b[^>]*\/relationships\/table[^>]*\/>/g, "");
    zip.file(entry.name, xml);
  }
  return zip.generateAsync({ type: "nodebuffer" });
}

function cellText(value: ExcelJS.CellValue) {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    if ("result" in value) return String(value.result ?? "").trim();
    if ("text" in value) return String(value.text ?? "").trim();
    if ("richText" in value) return value.richText.map((part) => part.text).join("").trim();
  }
  return String(value).trim();
}

function headerKey(value: string) {
  return value.toLowerCase().replace(/[\s_\-/]/g, "");
}

async function parseWorkbook(file: File) {
  const workbook = new ExcelJS.Workbook();
  const normalized = await normalizeXlsxForExcelJs(Buffer.from(await file.arrayBuffer()));
  await workbook.xlsx.load(normalized as unknown as ExcelJS.Buffer);
  const sheet = workbook.getWorksheet("课程目录");
  if (!sheet) throw new Error("Excel 必须包含名为“课程目录”的工作表，请使用标准模板");

  const headers = new Map<string, number>();
  sheet.getRow(1).eachCell((cell, column) => headers.set(headerKey(cellText(cell.value)), column));
  const requiredHeaders = ["课程代号", "课程名称", "课程天数", "课程价格", "启用状态"];
  const missingHeaders = requiredHeaders.filter((name) => !headers.has(headerKey(name)));
  if (missingHeaders.length) throw new Error(`标准表头缺少：${missingHeaders.join("、")}，请使用后台下载的标准模板`);
  const columns = {
    code: headers.get(headerKey("课程代号"))!,
    title: headers.get(headerKey("课程名称"))!,
    days: headers.get(headerKey("课程天数"))!,
    price: headers.get(headerKey("课程价格"))!,
    active: headers.get(headerKey("启用状态"))!
  };

  const rows: ImportCourse[] = [];
  const errors: string[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber++) {
    const row = sheet.getRow(rowNumber);
    const code = cellText(row.getCell(columns.code).value);
    const title = cellText(row.getCell(columns.title).value);
    const daysText = cellText(row.getCell(columns.days).value);
    const priceText = cellText(row.getCell(columns.price).value);
    const activeText = cellText(row.getCell(columns.active).value);
    if (!code && !title && !daysText && !priceText) continue;
    const days = Number(daysText);
    const price = priceText === "" ? null : Number(priceText.replace(/[,，￥¥]/g, ""));
    const normalized = normalizeCourseCode(code);
    if (!code || !title) {
      errors.push(`第 ${rowNumber} 行：课程代号和课程名称不能为空`);
      continue;
    }
    if (isExamCourseCode(code)) {
      skipped.push(`第 ${rowNumber} 行：${code} 为 CP 考试课程，已排除`);
      continue;
    }
    if (!Number.isFinite(days) || days <= 0) {
      errors.push(`第 ${rowNumber} 行：课程天数必须是大于 0 的数字`);
      continue;
    }
    if (price !== null && (!Number.isFinite(price) || price < 0)) {
      errors.push(`第 ${rowNumber} 行：课程价格格式不正确`);
      continue;
    }
    if (activeText && !["启用", "停用"].includes(activeText)) {
      errors.push(`第 ${rowNumber} 行：启用状态只能填写“启用”或“停用”`);
      continue;
    }
    if (seen.has(normalized)) {
      errors.push(`第 ${rowNumber} 行：课程代号 ${code} 在文件中重复`);
      continue;
    }
    seen.add(normalized);
    rows.push({
      code,
      title,
      days,
      price,
      isActive: activeText !== "停用"
    });
  }
  if (!rows.length && !errors.length) errors.push("Excel 中没有可导入的课程数据");
  return { rows, errors, skipped };
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const form = await request.formData();
    const file = form.get("file");
    const commit = String(form.get("commit") || "") === "true";
    if (!(file instanceof File)) throw new Error("请选择课程表 Excel 文件");
    if (!/\.xlsx$/i.test(file.name)) throw new Error("课程表必须是 .xlsx 文件");
    const parsed = await parseWorkbook(file);
    if (!commit) {
      return NextResponse.json({ count: parsed.rows.length, errors: parsed.errors, skipped: parsed.skipped, preview: parsed.rows.slice(0, 10) });
    }
    if (parsed.errors.length) {
      return NextResponse.json({ error: "Excel 中存在错误，请修正后重新上传", errors: parsed.errors }, { status: 400 });
    }
    const result = await saveCatalogCourses(parsed.rows);
    return NextResponse.json({ ...result, count: parsed.rows.length, skipped: parsed.skipped });
  } catch (error) {
    return jsonError(error);
  }
}
