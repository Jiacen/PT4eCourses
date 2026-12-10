import crypto from "node:crypto";
import fs from "node:fs/promises";
import pg from "pg";

export const fixtureCode = () => "QA" + crypto.randomBytes(5).toString("hex").toUpperCase();
export function assertTestEnvironment() {
  if (process.env.APP_ENV !== "test" || !process.env.DATABASE_URL ||
    decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1)) !== "db_materials_test") {
    throw new Error("Integration tests may only run against db_materials_test");
  }
}
export async function ownerConnection() {
  assertTestEnvironment();
  const filename=process.env.PG_TEST_OWNER_ENV_FILE;
  if (!filename) throw new Error("Set PG_TEST_OWNER_ENV_FILE for isolated fixture setup and cleanup");
  const contents=await fs.readFile(filename,"utf8");
  const url=/^DATABASE_URL=(.+)$/m.exec(contents)?.[1].trim();
  if (!url || decodeURIComponent(new URL(url).pathname.slice(1)) !== "db_materials_test") throw new Error("Test owner database mismatch");
  const client=new pg.Client({connectionString:url,application_name:"materials-integration-test"});
  await client.connect();
  return client;
}
export function pdfBytes(label="Textbook integration test") {
  const safe=label.replace(/[^A-Za-z0-9 ]/g," ");
  const stream=`BT /F1 16 Tf 50 740 Td (${safe}) Tj ET`;
  const objects=[
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`
  ];
  let body="%PDF-1.4\n";
  const offsets=[0];
  objects.forEach((object,index)=>{offsets.push(Buffer.byteLength(body));body+=`${index+1} 0 obj\n${object}\nendobj\n`;});
  const xref=Buffer.byteLength(body);
  body+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) body+=String(offset).padStart(10,"0")+" 00000 n \n";
  body+=`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body,"ascii");
}
export async function cleanupFixture(client,code) {
  if (!/^QA[A-F0-9]{10}$/.test(code)) throw new Error("Refusing to clean non-fixture data");
  await client.query("reset role");
  await client.query("begin");
  try {
    const books=(await client.query("select id from library.textbooks where course_code=$1",[code])).rows.map(row=>row.id);
    const files=(await client.query("select id from library.files where file_name like $1",[code+"%"])).rows.map(row=>row.id);
    await client.query("delete from ebook.events where course_id in (select id from ebook.courses where course_code=$1)",[code]);
    await client.query("delete from ebook.courses where course_code=$1",[code]);
    await client.query("delete from library.version_files where version_id in (select id from library.versions where textbook_id=any($1::text[]))",[books]);
    await client.query("delete from library.versions where textbook_id=any($1::text[]) and kind='print'",[books]);
    await client.query("delete from library.versions where textbook_id=any($1::text[])",[books]);
    await client.query("delete from library.textbooks where id=any($1::text[])",[books]);
    await client.query("delete from library.files where id=any($1::text[])",[files]);
    await client.query("delete from ebook.course_catalog where code=$1",[code]);
    await client.query("commit");
  } catch(error) { await client.query("rollback"); throw error; }
}
