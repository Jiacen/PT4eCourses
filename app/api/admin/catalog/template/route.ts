import fs from "fs/promises";
import path from "path";
import { requireAdmin } from "@/lib/http";

export async function GET() {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  const buffer = await fs.readFile(path.join(process.cwd(), "templates", "course-catalog-template.xlsx"));
  return new Response(buffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": "attachment; filename*=UTF-8''course-catalog-template.xlsx"
    }
  });
}
