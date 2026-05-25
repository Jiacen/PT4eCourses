import { NextResponse } from "next/server";
import { z } from "zod";
import { savePrivatePdf } from "@/lib/files";
import { jsonError, requireAdmin } from "@/lib/http";
import { createMaterial } from "@/lib/store";

const fields = z.object({
  courseId: z.string().min(1),
  title: z.string().min(1),
  sortOrder: z.coerce.number().int().min(0).default(0)
});

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new Error("请选择 PDF 文件");
    const input = fields.parse({
      courseId: form.get("courseId"),
      title: form.get("title"),
      sortOrder: form.get("sortOrder") || 0
    });
    const saved = await savePrivatePdf(file);
    const material = await createMaterial({ ...input, ...saved });
    return NextResponse.json({ material });
  } catch (error) {
    return jsonError(error);
  }
}
