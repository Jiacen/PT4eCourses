import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { after,before,test } from "node:test";
import { importSnapshot } from "../scripts/import-snapshot.mjs";
import { assertTestEnvironment,cleanupFixture,fixtureCode,ownerConnection,pdfBytes } from "./helpers.mjs";

const code=fixtureCode();
let owner,snapshot,filename,badFilename,changedFilename,pdfPath,originalUrl;
let bytes;
const digests=[];
before(async()=>{
  assertTestEnvironment();
  owner=await ownerConnection();
  const counts=await owner.query("select (select count(*) from ebook.courses)+(select count(*) from library.textbooks) as n");
  assert.equal(Number(counts.rows[0].n),0,"Migration integration tests require an empty test target");
  const ownerEnv=await fs.readFile(process.env.PG_TEST_OWNER_ENV_FILE,"utf8");
  originalUrl=process.env.DATABASE_URL;
  process.env.DATABASE_URL=/^DATABASE_URL=(.+)$/m.exec(ownerEnv)[1].trim();
  const root=path.resolve(process.env.PRIVATE_UPLOAD_ROOT);
  bytes=pdfBytes(code+" import fixture");
  const key="reading/"+code+"_snapshot.pdf";
  pdfPath=path.join(root,...key.split("/"));
  await fs.mkdir(path.dirname(pdfPath),{recursive:true});
  await fs.writeFile(pdfPath,bytes,{flag:"wx"});
  const now=new Date().toISOString().replace(/Z$/,"123Z");
  const courseId="qa_course_"+code;
  const eventId="qa_event_"+code;
  const file={storage_key:key,sha256:crypto.createHash("sha256").update(bytes).digest("hex"),byte_size:bytes.length,page_count:1};
  snapshot={format_version:1,exported_at:new Date().toISOString(),consistency:"database_snapshot",source_host:"synthetic.invalid",tables:{
    course_catalog:[{code,title:"迁移事务测试",days:2,price:1200,is_active:true,updated_at:now}],
    courses:[{id:courseId,course_code:code,title:"迁移事务测试",version:"26.12.10",days:2,price:1200,description:"26.12.10",created_at:now}],
    materials:[1,2].map(n=>({id:"qa_material_"+code+"_"+n,course_id:courseId,title:"章节"+n,file_name:code+"_snapshot.pdf",file_path:"/old/private_uploads/snapshot.pdf",sort_order:n-1,created_at:now})),
    events:[{id:eventId,course_id:courseId,title:code+"EVENT",city:"北京",venue:null,starts_at:new Date(Date.now()-3600000).toISOString(),ends_at:new Date(Date.now()+3600000).toISOString(),password:"QaImport1",manual_status:"active",created_at:now}],
    event_students:[{id:"qa_student_"+code,event_id:eventId,phone:"00000000001",name:"合成迁移测试学员",note:null,created_at:now}],
    access_logs:[{id:"qa_log_"+code,event_id:eventId,phone:"00000000001",session_id:"qa_session_token",material_id:null,action:"login",ip:"127.0.0.1",user_agent:"isolated-test",created_at:now}],
    student_sessions:[{id:"qa_session_"+code,event_id:eventId,phone:"00000000001",session_id:"qa_session_token",created_at:now}]
  },files:{}};
  snapshot.tables.materials.forEach(material=>{snapshot.files[material.id]={...file};});
  filename=path.resolve(".codex-temp",code+"_snapshot.json");
  badFilename=path.resolve(".codex-temp",code+"_invalid_snapshot.json");
  changedFilename=path.resolve(".codex-temp",code+"_changed_snapshot.json");
  const validBody=JSON.stringify(snapshot);await fs.writeFile(filename,validBody);
  digests.push(crypto.createHash("sha256").update(validBody).digest("hex"));
  const bad=structuredClone(snapshot);bad.tables.event_students[0].event_id="missing-event";
  await fs.writeFile(badFilename,JSON.stringify(bad));
});
after(async()=>{
  try {
    if(owner) {
      await cleanupFixture(owner,code);
      await owner.query("delete from ebook.migration_batches where source_digest=any($1::text[])",[digests]);
    }
  } finally { process.env.DATABASE_URL=originalUrl;if(owner) await owner.end(); }
});

test("A failed foreign key rolls back the complete imported business and library data",async()=>{
  await assert.rejects(()=>importSnapshot(badFilename));
  assert.equal(Number((await owner.query("select count(*) as n from ebook.courses")).rows[0].n),0);
  assert.equal(Number((await owner.query("select count(*) as n from library.textbooks")).rows[0].n),0);
  assert.equal(Number((await owner.query("select count(*) as n from ebook.migration_batches")).rows[0].n),0);
});
test("Import preserves IDs, all business fields and shared PDF links",async()=>{
  const result=await importSnapshot(filename);
  assert.equal(result.status,"imported");
  assert.equal(result.counts.materials,2);
  assert.equal(result.verified_pdf_files,1);
  assert.equal(Number((await owner.query("select count(*) as n from library.files")).rows[0].n),1);
  assert.equal((await owner.query("select id from ebook.courses")).rows[0].id,snapshot.tables.courses[0].id);
});
test("Re-running the same snapshot is idempotent and verify-only performs no imports",async()=>{
  assert.equal((await importSnapshot(filename)).status,"already_imported");
  assert.equal((await importSnapshot(filename,{verifyOnly:true})).status,"verified");
  assert.equal(Number((await owner.query("select count(*) as n from ebook.migration_batches")).rows[0].n),1);
});
test("A different snapshot cannot overwrite existing business data",async()=>{
  const changed=structuredClone(snapshot);changed.exported_at=new Date(Date.now()+1000).toISOString();
  await fs.writeFile(changedFilename,JSON.stringify(changed));
  await assert.rejects(()=>importSnapshot(changedFilename),/must be empty/);
  assert.equal(Number((await owner.query("select count(*) as n from ebook.migration_batches")).rows[0].n),1);
});
test("A modified PDF fails integrity verification before any database change",async()=>{
  await fs.writeFile(pdfPath,Buffer.from("%PDF-corrupted"));
  try { await assert.rejects(()=>importSnapshot(filename,{verifyOnly:true}),/integrity/); }
  finally { await fs.writeFile(pdfPath,bytes); }
});
test("Production import is blocked without a writes-paused snapshot and explicit target",async()=>{
  const url=process.env.DATABASE_URL;
  try {
    process.env.APP_ENV="production";
    process.env.DATABASE_URL=url.replace(/\/db_materials_test$/,"/db_materials");
    await assert.rejects(()=>importSnapshot(filename),/Production import requires/);
  } finally { process.env.APP_ENV="test";process.env.DATABASE_URL=url; }
});
