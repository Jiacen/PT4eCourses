import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after,before,test } from "node:test";
import ExcelJS from "exceljs";
import { assertTestEnvironment,cleanupFixture,fixtureCode,ownerConnection,pdfBytes } from "./helpers.mjs";

const code=fixtureCode();
const phone="00000000001";
const coursePassword="QaHttp123";
const base=process.env.TEST_BASE_URL;
if (!base || !["127.0.0.1","localhost"].includes(new URL(base).hostname)) throw new Error("TEST_BASE_URL must point to a local test server or SSH tunnel");
let owner,adminCookie,studentCookie,oldCookie,first,second,event,otherEvent,chapter,otherChapter;
const printFileId="qa_http_print_"+code;
const printVersionId="qa_http_edition_"+code;
async function request(route,{cookie,body,method="GET"}={}) {
  const headers={};
  if (cookie) headers.Cookie=cookie;
  if (body && !(body instanceof FormData)) headers["Content-Type"]="application/json";
  return fetch(new URL(route,base),{method,headers,body:body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,redirect:"manual"});
}
async function json(response,expected=200) {
  const data=await response.json();
  assert.equal(response.status,expected,"HTTP request failed: "+response.status+" "+(data.error || ""));
  return data;
}
function cookie(response) {
  const value=response.headers.get("set-cookie");
  assert.ok(value,"Expected a session cookie");
  return value.split(";")[0];
}
async function importRoster(eventId) {
  const book=new ExcelJS.Workbook();
  const sheet=book.addWorksheet("课程信息");
  sheet.getCell("E1").value="学员姓名";
  sheet.getCell("G1").value="参培人员手机";
  sheet.getCell("A2").value="此列不导入";
  sheet.getCell("E2").value="隔离接口测试学员";
  sheet.getCell("G2").value=phone;
  sheet.getCell("E3").value="无效号码";
  sheet.getCell("G3").value="invalid";
  const form=new FormData();
  form.append("file",new Blob([await book.xlsx.writeBuffer()]),code+"_students.xlsx");
  return json(await request(`/api/admin/events/${eventId}/students`,{method:"POST",cookie:adminCookie,body:form}));
}

before(async()=>{
  assertTestEnvironment();
  owner=await ownerConnection();
  const login=await request("/api/admin/login",{method:"POST",body:{password:process.env.ADMIN_PASSWORD}});
  await json(login); adminCookie=cookie(login);
  const environment=await json(await request("/api/admin/environment",{cookie:adminCookie}));
  assert.equal(environment.mode,"postgres");
  assert.equal(environment.environment,"test");
  assert.equal(environment.database,"db_materials_test","Refusing to write fixtures to a non-test application");
  await json(await request("/api/admin/catalog",{method:"POST",cookie:adminCookie,body:{code,title:"隔离接口测试课程",days:2,price:2500,isActive:true}}));
  first=(await json(await request("/api/admin/courses",{method:"POST",cookie:adminCookie,body:{courseCode:code,version:"26.12.10"}}))).course;
  second=(await json(await request("/api/admin/courses",{method:"POST",cookie:adminCookie,body:{courseCode:code,version:"26.12.11"}}))).course;
  const form=new FormData();
  form.append("courseCode",code);form.append("version","26.12.10");form.append("paths",JSON.stringify(["章节一.pdf"]));
  form.append("files",new Blob([pdfBytes(code+" chapter")],{type:"application/pdf"}),code+"_chapter.pdf");
  chapter=(await json(await request("/api/admin/course-upload",{method:"POST",cookie:adminCookie,body:form}))).materials[0];
  const secondForm=new FormData();
  secondForm.append("courseId",second.id);secondForm.append("title","第二版本章节");
  secondForm.append("file",new Blob([pdfBytes(code+" other version")],{type:"application/pdf"}),code+"_other.pdf");
  otherChapter=(await json(await request("/api/admin/materials",{method:"POST",cookie:adminCookie,body:secondForm}))).material;
  const fields={city:"北京",startsAt:new Date(Date.now()-3600000).toISOString(),endsAt:new Date(Date.now()+86400000).toISOString(),password:coursePassword};
  event=(await json(await request("/api/admin/events",{method:"POST",cookie:adminCookie,body:{...fields,courseId:first.id,title:code+"001"}}))).event;
  otherEvent=(await json(await request("/api/admin/events",{method:"POST",cookie:adminCookie,body:{...fields,courseId:second.id,title:code+"002"}}))).event;
  await importRoster(event.id);await importRoster(otherEvent.id);
});
after(async()=>{
  try { if(owner) await cleanupFixture(owner,code); }
  finally { if(owner) await owner.end(); }
});

test("Unauthenticated clients cannot access admin data or private PDFs",async()=>{
  assert.equal((await request("/api/admin/courses")).status,401);
  assert.equal((await request(`/api/student/materials/${chapter.id}`)).status,401);
  assert.equal((await request("/private_uploads/reading/not-public.pdf")).status,404);
});
test("Catalogue, course versions and uploaded chapters preserve existing response shapes",async()=>{
  const found=await json(await request(`/api/admin/courses?lookup=${code}`,{cookie:adminCookie}));
  assert.equal(found.courses[0].price,2500);
  const courses=await json(await request("/api/admin/courses",{cookie:adminCookie}));
  const selected=courses.courses.find(item=>item.id===first.id);
  assert.equal(selected.version,"26.12.10");
  assert.equal(selected.materials[0].title,"章节一");
});
test("Roster import uses the supported name and phone headers and ignores other fields",async()=>{
  const result=await importRoster(event.id);
  assert.equal(result.count,1);
  assert.deepEqual(result.invalid,["invalid"]);
  assert.equal(result.students[0].name,"隔离接口测试学员");
  assert.equal(result.students[0].phone,phone);
  assert.equal(result.students[0].note,null);
});
test("A phone bound to two active events is asked to choose its course event",async()=>{
  const result=await json(await request("/api/student/login",{method:"POST",body:{phone,password:coursePassword}}));
  assert.equal(result.requiresEventSelection,true);
  assert.deepEqual(new Set(result.events.map(item=>item.id)),new Set([event.id,otherEvent.id]));
});
test("Student identity contains only chapters from the selected course version",async()=>{
  const login=await request("/api/student/login",{method:"POST",body:{phone,password:coursePassword,eventId:event.id}});
  await json(login); studentCookie=cookie(login);oldCookie=studentCookie;
  const me=await json(await request("/api/student/me",{cookie:studentCookie}));
  assert.equal(me.event.id,event.id);
  assert.equal(me.materials.length,1);
  assert.equal(me.materials[0].id,chapter.id);
  assert.equal("filePath" in me.materials[0],false);
  assert.equal((await request(`/api/student/materials/${otherChapter.id}`,{cookie:studentCookie})).status,403);
});
test("Logging in again invalidates the previous session and serves the PDF inline",async()=>{
  const login=await request("/api/student/login",{method:"POST",body:{phone,password:coursePassword,eventId:event.id}});
  await json(login);studentCookie=cookie(login);
  assert.equal((await request("/api/student/me",{cookie:oldCookie})).status,401);
  const response=await request(`/api/student/materials/${chapter.id}`,{cookie:studentCookie});
  assert.equal(response.status,200);
  assert.match(response.headers.get("content-type"),/application\/pdf/);
  assert.match(response.headers.get("content-disposition"),/^inline;/);
  assert.equal(response.headers.get("cache-control"),"no-store");
  assert.equal(Buffer.from(await response.arrayBuffer()).subarray(0,5).toString(),"%PDF-");
});
test("Overwriting a PDF preserves its chapter ID and uses the revised file",async()=>{
  const revised=pdfBytes(code+" revised via HTTP");
  const form=new FormData();
  form.append("courseCode",code);form.append("version","26.12.10");form.append("overwrite","true");form.append("paths",JSON.stringify(["章节一.pdf"]));
  form.append("files",new Blob([revised],{type:"application/pdf"}),code+"_revised.pdf");
  const result=await json(await request("/api/admin/course-upload",{method:"POST",cookie:adminCookie,body:form}));
  assert.equal(result.overwritten,1);
  const response=await request(`/api/student/materials/${chapter.id}`,{cookie:studentCookie});
  assert.equal(response.status,200);
  assert.equal(crypto.createHash("sha256").update(Buffer.from(await response.arrayBuffer())).digest("hex"),crypto.createHash("sha256").update(revised).digest("hex"));
});
test("Printing edition IDs never work through the student PDF endpoint",async()=>{
  const parent=(await owner.query("select v.id,v.textbook_id from ebook.courses c join library.versions v on v.id=c.library_version_id where c.id=$1",[first.id])).rows[0];
  const bytes=pdfBytes(code+" private print");
  await owner.query("insert into library.versions(id,textbook_id,kind,version_name,related_reading_version_id) values($1,$2,'print','P1',$3)",[printVersionId,parent.textbook_id,parent.id]);
  await owner.query("insert into library.files(id,kind,storage_key,file_name,byte_size,sha256) values($1,'print',$2,$3,$4,$5)",
    [printFileId,"print/"+code+".pdf",code+"_print.pdf",bytes.length,crypto.createHash("sha256").update(bytes).digest("hex")]);
  await owner.query("insert into library.version_files(id,version_id,file_id,kind,title) values($1,$2,$3,'print','印刷版')",["qa_http_link_"+code,printVersionId,printFileId]);
  assert.equal((await request(`/api/student/materials/${printFileId}`,{cookie:studentCookie})).status,403);
  assert.equal((await request(`/api/student/materials/${printVersionId}`,{cookie:studentCookie})).status,403);
});
test("Pause, access logs and archive use the PostgreSQL data source",async()=>{
  const logs=await json(await request(`/api/admin/logs?eventId=${event.id}`,{cookie:adminCookie}));
  assert.ok(logs.logs.some(item=>item.action==="open_material"));
  await json(await request(`/api/admin/events/${event.id}/status`,{method:"POST",cookie:adminCookie,body:{manualStatus:"paused"}}));
  assert.equal((await request(`/api/student/materials/${chapter.id}`,{cookie:studentCookie})).status,403);
  await json(await request(`/api/admin/events/${event.id}/status`,{method:"POST",cookie:adminCookie,body:{manualStatus:"archived"}}));
  const active=await json(await request("/api/admin/events",{cookie:adminCookie}));
  const archived=await json(await request("/api/admin/events?status=archived",{cookie:adminCookie}));
  assert.equal(active.events.some(item=>item.id===event.id),false);
  assert.equal(archived.events.some(item=>item.id===event.id),true);
});
test("Roster clearing only affects the chosen course event",async()=>{
  await json(await request(`/api/admin/events/${otherEvent.id}/students`,{method:"DELETE",cookie:adminCookie}));
  const cleared=await json(await request(`/api/admin/events/${otherEvent.id}/students`,{cookie:adminCookie}));
  const other=await json(await request(`/api/admin/events/${event.id}/students`,{cookie:adminCookie}));
  assert.equal(cleared.students.length,0);
  assert.equal(other.students.length,1);
});
