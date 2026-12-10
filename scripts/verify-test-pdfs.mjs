import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import pg from "pg";
import { createCanvas } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { assertTestEnvironment } from "../tests/helpers.mjs";

assertTestEnvironment();
const require=createRequire(import.meta.url);
const packageRoot=path.dirname(require.resolve("pdfjs-dist/package.json"));
const root=await fs.realpath(process.env.PRIVATE_UPLOAD_ROOT);
const client=new pg.Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000});
let verified=0,rendered=0,totalPages=0;
try {
  await client.connect();
  const marker=(await client.query("select environment,current_database() as database from ebook.platform_state where singleton")).rows[0];
  if(marker?.environment!=="test" || marker.database!=="db_materials_test") throw new Error("Test database marker mismatch");
  const files=(await client.query("select distinct f.storage_key,f.sha256,f.byte_size from library.files f join ebook.materials m on m.library_file_id=f.id where f.kind='reading' order by f.storage_key")).rows;
  for(const file of files) {
    const filename=await fs.realpath(path.resolve(root,...file.storage_key.split("/")));
    const relative=path.relative(root,filename);
    if(relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("PDF path outside private test root");
    const bytes=await fs.readFile(filename);
    if(bytes.length!==Number(file.byte_size) || crypto.createHash("sha256").update(bytes).digest("hex")!==file.sha256) throw new Error("PDF integrity mismatch");
    const task=getDocument({data:new Uint8Array(bytes),verbosity:0,
      standardFontDataUrl:path.join(packageRoot,"standard_fonts").replaceAll("\\","/")+"/",cMapUrl:path.join(packageRoot,"cmaps").replaceAll("\\","/")+"/",wasmUrl:path.join(packageRoot,"wasm").replaceAll("\\","/")+"/"});
    const pdf=await task.promise;
    try {
      totalPages+=pdf.numPages;
      for(const number of new Set([1,pdf.numPages])) {
        const page=await pdf.getPage(number);const viewport=page.getViewport({scale:0.3});
        const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height));
        await page.render({canvas,viewport}).promise;rendered++;
      }
      verified++;
    } finally {await task.destroy();}
  }
  console.log(JSON.stringify({environment:"test",verified_pdf_files:verified,rendered_first_and_last_pages:rendered,total_document_pages:totalPages,pdf_bytes_exported:0}));
} finally {await client.end();}
