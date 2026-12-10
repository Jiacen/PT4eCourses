const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname,"..");
const envFile = process.env.MATERIALS_ENV_FILE || "/root/.materials-migration/test.server.env";
const runtime = JSON.parse(fs.readFileSync("/opt/materials-runtime/selected-runtime.json","utf8"));
if (!runtime.root.startsWith("/opt/materials-runtime/node-v24.")) throw new Error("Unexpected isolated Node runtime");
const settings = {};
for (const line of fs.readFileSync(envFile,"utf8").split(/\r?\n/)) {
  const match=/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line.trim());
  if(match) settings[match[1]]=match[2].trim();
}
if (settings.APP_ENV !== "test" || settings.DATA_STORE_MODE !== "postgres") throw new Error("This configuration only starts the isolated test application");
module.exports = {
  apps: [{
    name:"materials-test",cwd:root,script:"node_modules/next/dist/bin/next",
    args:["start","--hostname","127.0.0.1","--port","3002"],interpreter:path.join(runtime.root,"bin/node"),
    exec_mode:"fork",instances:1,max_memory_restart:"1G",restart_delay:3000,
    kill_timeout:5000,watch:false,time:true,
    env:{...settings,NODE_ENV:"production",PATH:path.join(runtime.root,"bin")+":"+process.env.PATH}
  }]
};
