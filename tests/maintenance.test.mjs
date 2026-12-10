import assert from "node:assert/strict";
import crypto from "node:crypto";
import { test } from "node:test";
import { assertTestEnvironment } from "./helpers.mjs";

const base=process.env.TEST_BASE_URL;
assertTestEnvironment();
if (!base || !["127.0.0.1","localhost"].includes(new URL(base).hostname)) throw new Error("Maintenance tests require a local-only test URL");
test("Maintenance blocks student reads and writes before reaching business handlers",async()=>{
  for (const [route,method] of [["/api/student/me","GET"],["/api/student/login","POST"],["/api/admin/courses","POST"]]) {
    const response=await fetch(new URL(route,base),{method,headers:{"Content-Type":"application/json"},body:method==="POST" ? "{}":undefined});
    assert.equal(response.status,503);
    assert.equal(response.headers.get("cache-control"),"no-store");
    assert.ok(response.headers.get("retry-after"));
  }
});
test("The maintenance health exception still requires a valid admin session",async()=>{
  assert.equal((await fetch(new URL("/api/admin/environment",base))).status,401);
  const payload=Buffer.from(JSON.stringify({role:"admin",iat:Date.now()})).toString("base64url");
  const signature=crypto.createHmac("sha256",process.env.SESSION_SECRET).update(payload).digest("base64url");
  const response=await fetch(new URL("/api/admin/environment",base),{headers:{Cookie:`${process.env.SESSION_COOKIE_NAME || "course_session"}=${payload}.${signature}`}});
  assert.equal(response.status,200);
  const result=await response.json();
  assert.equal(result.mode,"postgres");assert.equal(result.database,"db_materials_test");
});
