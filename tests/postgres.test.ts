import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { after, before, test } from "node:test";
import type { Client } from "pg";
import * as store from "../lib/store";
import { closeDatabase, query } from "../lib/database";
import { describePrivatePdf, readPrivateFile, savePrivatePdf, uploadRoot } from "../lib/files";
import { getStoreMode, postgresSettings } from "../lib/storeConfig";
import type { Course, CourseEvent, Material } from "../lib/types";
import { assertTestEnvironment, cleanupFixture, fixtureCode, ownerConnection, pdfBytes } from "./helpers.mjs";

const code: string=fixtureCode();
const phone="00000000001";
const password="QaTest123";
let owner:Client;
let first:Course;
let second:Course;
let current:CourseEvent;
let chapter:Material;
let originalPath:string;
const printFileId="qa_print_"+code;
const printVersionId="qa_edition_"+code;

before(async()=>{
  assertTestEnvironment();
  owner=await ownerConnection();
  await store.saveCatalogCourse({code,title:"隔离教材迁移测试",days:2,price:1234.5,isActive:true});
  first=await store.createCourse({courseCode:code,title:"隔离教材迁移测试",version:"26.12.10",days:2,price:1234.5});
  second=await store.createCourse({courseCode:code,title:"隔离教材迁移测试",version:"26.12.11",days:2,price:1234.5});
  const saved=await savePrivatePdf(new File([pdfBytes(code+" first")],code+"_chapter.pdf",{type:"application/pdf"}));
  chapter=await store.createMaterial({courseId:first.id,title:"测试章节",sortOrder:0,...saved});
  originalPath=saved.filePath;
  current=await store.createEvent({courseId:first.id,title:code+"CURRENT",city:"北京",startsAt:new Date(Date.now()-3600000).toISOString(),
    endsAt:new Date(Date.now()+3600000).toISOString(),password});
  await store.replaceEventStudents(current.id,[{phone,name:"隔离测试学员"}]);
});
after(async()=>{
  try { if(owner) await cleanupFixture(owner,code); }
  finally { await closeDatabase(); if(owner) await owner.end(); }
});

test("PostgreSQL preserves catalogue overrides, numeric values, versions and UTC dates",async()=>{
  assert.equal(getStoreMode(),"postgres");
  const found=await store.findCatalogCourse(code.toLowerCase());
  assert.equal(found?.price,1234.5);
  assert.equal(found?.days,2);
  assert.equal((await store.searchCatalogCourses(code)).length,1);
  assert.equal((await store.listCourses()).filter(item=>item.courseCode===code).length,2);
  assert.match(current.startsAt,/Z$/);
  await assert.rejects(()=>store.createCourse({...first,description:first.description ?? undefined,version:first.version}),/已存在/);
  await assert.rejects(()=>store.saveCatalogCourse({code:code+"CP",title:"认证考试",days:1,price:1,isActive:true}),/考试/);
});

test("Replacing a roster is atomic when duplicate phone numbers fail",async()=>{
  await assert.rejects(()=>store.replaceEventStudents(current.id,[{phone,name:"一"},{phone,name:"二"}]));
  const roster=await store.listEventStudents(current.id);
  assert.equal(roster.length,1);
  assert.equal(roster[0].name,"隔离测试学员");
});

test("Only bound active course events are available to a student",async()=>{
  assert.equal((await store.findStudentEvents(phone,password)).some(item=>item.id===current.id),true);
  assert.equal((await store.findStudentEvents("00000000002",password)).some(item=>item.id===current.id),false);
  await store.setEventStatus(current.id,"paused");
  assert.equal(await store.getStudentContext(phone,current.id),null);
  await store.setEventStatus(current.id,"active");
  const context=await store.getStudentContext(phone,current.id);
  assert.equal(context?.materials[0].id,chapter.id);
  assert.equal(await store.getMaterialForStudent(phone,current.id,"not-a-chapter"),null);
});

test("Concurrent logins leave exactly one active session for a phone and course event",async()=>{
  const ids=Array.from({length:16},()=>crypto.randomUUID());
  await Promise.all(ids.map(sessionId=>store.setActiveStudentSession({eventId:current.id,phone,sessionId})));
  const valid=await Promise.all(ids.map(sessionId=>store.isActiveStudentSession({eventId:current.id,phone,sessionId})));
  assert.equal(valid.filter(Boolean).length,1);
  assert.equal((await owner.query("select count(*)::int as n from ebook.student_sessions where event_id=$1 and phone=$2",[current.id,phone])).rows[0].n,1);
});

test("PDF replacement preserves chapter identity and the previous file revision",async()=>{
  const saved=await savePrivatePdf(new File([pdfBytes(code+" revised")],code+"_revised.pdf",{type:"application/pdf"}));
  await store.updateMaterialFile(chapter.id,saved);
  const chapters=await store.listMaterials(first.id);
  assert.equal(chapters.length,1);
  assert.equal(chapters[0].id,chapter.id);
  assert.equal(chapters[0].filePath,saved.filePath);
  assert.equal((await readPrivateFile(originalPath)).subarray(0,5).toString(),"%PDF-");
  const revisions=await owner.query("select is_current from library.version_files where material_id=$1",[chapter.id]);
  assert.equal(revisions.rows.length,2);
  assert.equal(revisions.rows.filter(row=>row.is_current).length,1);
});

test("Printing and reading permissions are enforced by PostgreSQL and file resolution",async()=>{
  const courseRow=(await owner.query("select library_version_id from ebook.courses where id=$1",[first.id])).rows[0];
  const version=(await owner.query("select textbook_id from library.versions where id=$1",[courseRow.library_version_id])).rows[0];
  const bytes=pdfBytes(code+" print");
  await fs.mkdir(path.join(uploadRoot,"print"),{recursive:true});
  await fs.writeFile(path.join(uploadRoot,"print",code+".pdf"),bytes);
  await owner.query("insert into library.versions(id,textbook_id,kind,version_name,related_reading_version_id) values($1,$2,'print','P1',$3)",
    [printVersionId,version.textbook_id,courseRow.library_version_id]);
  await owner.query("insert into library.files(id,kind,storage_key,file_name,byte_size,sha256) values($1,'print',$2,$3,$4,$5)",
    [printFileId,"print/"+code+".pdf",code+"_print.pdf",bytes.length,crypto.createHash("sha256").update(bytes).digest("hex")]);
  await owner.query("insert into library.version_files(id,version_id,file_id,kind,title) values($1,$2,$3,'print','供应商印刷文件')",
    ["qa_link_"+code,printVersionId,printFileId]);
  assert.equal((await query("select id from library.files where id=$1",[printFileId])).rows.length,0);
  assert.equal((await query("select id from library.versions where id=$1",[printVersionId])).rows.length,0);
  await assert.rejects(()=>readPrivateFile("print/"+code+".pdf"),/学员阅读教材/);
  await assert.rejects(()=>describePrivatePdf("../outside.pdf"),/非法/);
  await assert.rejects(()=>query("insert into ebook.materials(id,course_id,title,file_name,library_file_id) values($1,$2,'bad','bad.pdf',$3)",
    ["qa_bad_"+code,first.id,printFileId]));
  assert.equal(await store.getMaterialForStudent(phone,current.id,printFileId),null);
  await owner.query("set role materials_print_app");
  try {
    assert.equal((await owner.query("select id from library.files where id=$1",[printFileId])).rows.length,1);
    assert.equal((await owner.query("select id from library.files where kind='reading'")).rows.length,0);
    await assert.rejects(()=>owner.query("select * from ebook.event_students"));
  } finally { await owner.query("reset role"); }
});

test("Test account cannot connect to the production or SiCert business databases",async()=>{
  const rows=(await owner.query("select has_database_privilege('ebook_test','db_materials','CONNECT') as production, has_database_privilege('ebook_test','db_sicert','CONNECT') as sicert")).rows;
  assert.equal(rows[0].production,false);
  assert.equal(rows[0].sicert,false);
});

test("Missing or mismatched PostgreSQL configuration fails instead of using local JSON",()=>{
  const original=process.env.DATABASE_URL;
  try {
    delete process.env.DATABASE_URL;
    assert.throws(()=>getStoreMode(),/DATABASE_URL/);
    process.env.DATABASE_URL="postgresql://invalid@127.0.0.1/db_materials";
    assert.throws(()=>postgresSettings(),/db_materials_test/);
  } finally { process.env.DATABASE_URL=original; }
});

test("Deleting an in-use course is blocked; archiving preserves the underlying PDF",async()=>{
  await assert.rejects(()=>store.deleteCourse(first.id),/课程事件/);
  await store.setEventStatus(current.id,"archived");
  assert.equal((await store.listEvents()).some(item=>item.id===current.id),false);
  assert.equal((await store.listArchivedEvents()).some(item=>item.id===current.id),true);
  await store.deleteCourse(first.id);
  assert.equal((await store.listCourses()).some(item=>item.id===first.id),false);
  assert.equal((await readPrivateFile(originalPath)).subarray(0,5).toString(),"%PDF-");
});

test("Maintenance also blocks direct business-store calls independently of HTTP middleware",()=>{
  const previous=process.env.MAINTENANCE_MODE;
  try {
    process.env.MAINTENANCE_MODE="1";
    assert.throws(()=>store.listCourses(),/维护/);
    assert.throws(()=>store.createCourse({courseCode:code,title:"blocked",version:"26.12.12"}),/维护/);
  } finally {
    if(previous===undefined) delete process.env.MAINTENANCE_MODE;
    else process.env.MAINTENANCE_MODE=previous;
  }
});