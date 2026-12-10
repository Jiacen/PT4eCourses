const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname,"..");
const settings = JSON.parse(fs.readFileSync("/root/.materials-migration/production.server.json","utf8"));
const runtime = JSON.parse(fs.readFileSync("/opt/materials-runtime/selected-runtime.json","utf8"));
if (settings.APP_ENV !== "production" || settings.DATA_STORE_MODE !== "postgres" ||
  new URL(settings.DATABASE_URL).pathname !== "/db_materials" || !runtime.root.startsWith("/opt/materials-runtime/node-v24.")) {
  throw new Error("Unexpected production database or runtime");
}
const port=String(settings.PORT || "3003");
if (!["3000","3003"].includes(port)) throw new Error("Unexpected production port");
module.exports={apps:[{
  name:"materials-prod",cwd:root,script:"node_modules/next/dist/bin/next",
  args:["start","--port",port,...(port==="3003" ? ["--hostname","127.0.0.1"]:[])],
  interpreter:path.join(runtime.root,"bin/node"),exec_mode:"fork",instances:1,
  max_memory_restart:"1G",restart_delay:3000,kill_timeout:5000,watch:false,time:true,
  env:{...settings,NODE_ENV:"production",PATH:path.join(runtime.root,"bin")+":"+process.env.PATH}
}]};
