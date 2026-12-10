import fs from "node:fs/promises";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const sourceRoot="/var/www/onlinecourse_wibesite";
const output="/root/.materials-migration/production.server.json";
const sourceKeys=["ADMIN_PASSWORD","SESSION_SECRET","NEXT_PUBLIC_SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY"];
const applications=JSON.parse(execFileSync("pm2",["jlist"],{encoding:"utf8"}));
const source=applications.find(app=>app.name==="onlinecourse");
if (!source || source.pm2_env.status!=="online" || source.pm2_env.pm_cwd!==sourceRoot) throw new Error("Original production application must be running at its expected path");
const inherited=Object.fromEntries((await fs.readFile(`/proc/${source.pid}/environ`,"utf8")).split("\0").filter(Boolean).map(item=>{const split=item.indexOf("=");return [item.slice(0,split),item.slice(split+1)];}));
for (const key of sourceKeys) {
  delete process.env[key];
  if (inherited[key]) process.env[key]=inherited[key];
}
const sourceRequire=createRequire(sourceRoot+"/package.json");
const {loadEnvConfig}=sourceRequire("@next/env");
const loaded=loadEnvConfig(sourceRoot,false).combinedEnv;
if (sourceKeys.some(key=>!loaded[key] || /[\r\n]/.test(loaded[key]))) throw new Error("Existing production credentials and source configuration must be explicitly configured");
const sourceExport=sourceKeys.filter(key=>key.includes("SUPABASE")).map(key=>key+"="+loaded[key]).join("\n")+"\n";
await fs.writeFile("/root/.materials-migration/source.export.env",sourceExport,{mode:0o600});
try {
  const existing=JSON.parse(await fs.readFile(output,"utf8"));
  if (existing.APP_ENV!=="production" || new URL(existing.DATABASE_URL).pathname!=="/db_materials" || existing.ADMIN_PASSWORD!==loaded.ADMIN_PASSWORD || existing.SESSION_SECRET!==loaded.SESSION_SECRET) throw new Error("Existing production configuration differs from source or target");
  console.log(JSON.stringify({production_config_ready:true,existing_config_preserved:true,source_credentials_match:true}));
} catch(error) {
  if (error.code!=="ENOENT") throw error;
  const dbFile=await fs.readFile("/root/.materials-migration/production.app.env","utf8");
  const database={};
  for (const line of dbFile.split(/\r?\n/)) {
    const match=/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line.trim());
    if(match) database[match[1]]=match[2].trim();
  }
  const settings={...database,ADMIN_PASSWORD:loaded.ADMIN_PASSWORD,SESSION_SECRET:loaded.SESSION_SECRET,
    SESSION_COOKIE_NAME:"course_session",PORT:"3003",MAINTENANCE_MODE:"1"};
  await fs.writeFile(output,JSON.stringify(settings,null,2),{flag:"wx",mode:0o600});
  console.log(JSON.stringify({production_config_ready:true,existing_credentials_preserved:true,standby_only:true}));
}
