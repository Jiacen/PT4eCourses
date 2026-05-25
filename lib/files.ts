import fs from "fs/promises";
import path from "path";
import { id } from "./utils";

export const uploadRoot = path.join(process.cwd(), "private_uploads");

export async function savePrivatePdf(file: File) {
  if (file.type && file.type !== "application/pdf") {
    throw new Error("只支持上传 PDF 文件");
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  const baseName = path.basename(file.name.replace(/\\/g, "/"));
  const safeName = baseName.replace(/[^\w.\-\u4e00-\u9fa5]/g, "_");
  const storedName = `${id("pdf")}_${safeName}`;
  await fs.mkdir(uploadRoot, { recursive: true });
  const filePath = path.join(uploadRoot, storedName);
  await fs.writeFile(filePath, bytes);
  return { fileName: baseName, filePath };
}

export async function readPrivateFile(filePath: string) {
  const resolved = path.resolve(filePath);
  const root = path.resolve(uploadRoot);
  if (!resolved.startsWith(root)) {
    throw new Error("非法文件路径");
  }
  return fs.readFile(resolved);
}
