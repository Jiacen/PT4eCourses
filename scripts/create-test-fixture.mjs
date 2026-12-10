import fs from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import { assertTestEnvironment,cleanupFixture,fixtureCode,ownerConnection,pdfBytes } from "../tests/helpers.mjs";

assertTestEnvironment();
const filename=path.resolve(".codex-temp/ui-test-fixture.json");
if (process.argv.includes("--cleanup")) {
  const fixture=JSON.parse(await fs.readFile(filename,"utf8"));
  const owner=await ownerConnection();
  try { await cleanupFixture(owner,fixture.code); }
  finally { await owner.end(); }
  await fs.writeFile(filename,JSON.stringify({...fixture,cleaned:true},null,2));
  console.log(JSON.stringify({ui_fixture_cleaned:true}));
} else {
  const base=process.env.TEST_BASE_URL;
  if (!base || !["127.0.0.1","localhost"].includes(new URL(base).hostname)) throw new Error("A local test URL or SSH tunnel is required");
  const request=async(route,method,body,cookie)=>{
    const response=await fetch(new URL(route,base),{method,headers:{...(cookie ? {Cookie:cookie}:{}),...(body instanceof FormData ? {}:{"Content-Type":"application/json"})},body:body instanceof FormData ? body : body ? JSON.stringify(body):undefined});
    const data=await response.json();
    if (!response.ok) throw new Error("Test fixture request failed: "+response.status);
    return {response,data};
  };
  const login=await request("/api/admin/login","POST",{password:process.env.ADMIN_PASSWORD});
  const cookie=login.response.headers.get("set-cookie").split(";")[0];
  const environment=(await request("/api/admin/environment","GET",undefined,cookie)).data;
  if (environment.environment!=="test" || environment.database!=="db_materials_test") throw new Error("Refusing to create a non-test fixture");
  const code=fixtureCode();
  const owner=await ownerConnection();
  try {
    await request("/api/admin/catalog","POST",{code,title:"教材迁移验收样例",days:2,price:1000,isActive:true},cookie);
    const course=(await request("/api/admin/courses","POST",{courseCode:code,version:"26.12.10"},cookie)).data.course;
    const form=new FormData();form.append("courseId",course.id);form.append("title","第一章：迁移验收");
    form.append("file",new Blob([pdfBytes("SITRAIN TEXTBOOK MIGRATION TEST")],{type:"application/pdf"}),code+"_visual.pdf");
    const material=(await request("/api/admin/materials","POST",form,cookie)).data.material;
    if (process.argv.includes("--two-chapters")) {
      const additional=new FormData();additional.append("courseId",course.id);additional.append("title","第二章：安全升级回归");
      additional.append("file",new Blob([pdfBytes("SITRAIN SECURITY SECOND CHAPTER")],{type:"application/pdf"}),code+"_second.pdf");
      await request("/api/admin/materials","POST",additional,cookie);
    }
    const event=(await request("/api/admin/events","POST",{courseId:course.id,title:code+"VISUAL",city:"北京",startsAt:new Date(Date.now()-3600000).toISOString(),endsAt:new Date(Date.now()+86400000).toISOString(),password:"QaBrowser1"},cookie)).data.event;
    const workbook=new ExcelJS.Workbook();const sheet=workbook.addWorksheet("课程信息");
    sheet.getCell("E1").value="学员姓名";sheet.getCell("G1").value="参培人员手机";
    sheet.getCell("E2").value="迁移验收测试学员";sheet.getCell("G2").value="00000000001";
    const roster=new FormData();roster.append("file",new Blob([await workbook.xlsx.writeBuffer()]),code+"_students.xlsx");
    await request(`/api/admin/events/${event.id}/students`,"POST",roster,cookie);
    await fs.writeFile(filename,JSON.stringify({code,url:base,phone:"00000000001",password:"QaBrowser1",courseId:course.id,eventId:event.id,materialId:material.id,cleaned:false},null,2),{mode:0o600});
    console.log(JSON.stringify({ui_fixture_ready:true,url:base,private_fixture_file:filename}));
  } catch(error) { await cleanupFixture(owner,code);throw error; }
  finally { await owner.end(); }
}
