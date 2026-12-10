import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { getStoreMode } from "./storeConfig";
import { id } from "./utils";

export const uploadRoot = path.resolve(/* turbopackIgnore: true */ process.env.PRIVATE_UPLOAD_ROOT || path.join(process.cwd(), "private_uploads"));

function isInside(root: string, target: string) {
  const relative = path.relative(root, target);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

export function storageKey(filePath: string) {
  let key = filePath.replace(/\\/g, "/");
  if (path.isAbsolute(filePath) || path.win32.isAbsolute(filePath)) {
    const resolved = path.resolve(/* turbopackIgnore: true */ filePath);
    if (!isInside(uploadRoot, resolved)) throw new Error("教材文件不在当前环境的私有目录内，请先完成文件迁移");
    key = path.relative(uploadRoot, resolved).split(path.sep).join("/");
  }
  if (!key || key.split("/").some((part) => !part || part === "." || part === "..") || /^[a-z]:/i.test(key)) {
    throw new Error("非法文件路径");
  }
  return key;
}

export async function resolveReadingFile(filePath: string) {
  const key = storageKey(filePath);
  if (key.startsWith("print/") || (getStoreMode() === "postgres" && !key.startsWith("reading/"))) {
    throw new Error("该文件不属于学员阅读教材");
  }
  const resolved = path.resolve(/* turbopackIgnore: true */ uploadRoot, ...key.split("/"));
  if (!isInside(uploadRoot, resolved)) throw new Error("非法文件路径");
  const [realRoot, realFile] = await Promise.all([fs.realpath(/* turbopackIgnore: true */ uploadRoot), fs.realpath(/* turbopackIgnore: true */ resolved)]);
  if (!isInside(realRoot, realFile)) throw new Error("非法文件链接");
  return realFile;
}

export async function describePrivatePdf(filePath: string) {
  const key = storageKey(filePath);
  const bytes = await fs.readFile(/* turbopackIgnore: true */ await resolveReadingFile(filePath));
  if (!bytes.subarray(0, 1024).includes(Buffer.from("%PDF-"))) throw new Error("文件内容不是 PDF");
  return { storageKey: key, byteSize: bytes.length, sha256: crypto.createHash("sha256").update(bytes).digest("hex") };
}

export async function savePrivatePdf(file: File) {
  if (file.type && file.type !== "application/pdf") throw new Error("只支持上传 PDF 文件");
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!bytes.subarray(0, 1024).includes(Buffer.from("%PDF-"))) throw new Error("文件内容不是 PDF");
  const baseName = path.basename(file.name.replace(/\\/g, "/"));
  const safeName = baseName.replace(/[^\w.\-\u4e00-\u9fa5]/g, "_");
  const storedName = `${id("pdf")}_${safeName}`;
  const postgres = getStoreMode() === "postgres";
  const directory = postgres ? path.join(uploadRoot, "reading") : uploadRoot;
  const publicRoot = path.resolve(process.cwd(), "public");
  if (directory === publicRoot || isInside(publicRoot, directory)) throw new Error("教材不能保存到公开目录");
  await fs.mkdir(/* turbopackIgnore: true */ directory, { recursive: true });
  await fs.writeFile(path.join(/* turbopackIgnore: true */ directory, storedName), bytes, { flag: "wx" });
  return { fileName: baseName, filePath: postgres ? `reading/${storedName}` : path.join(directory, storedName) };
}

export async function readPrivateFile(filePath: string) {
  return fs.readFile(/* turbopackIgnore: true */ await resolveReadingFile(filePath));
}
