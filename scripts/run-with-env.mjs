import fs from "node:fs/promises";
import { spawn } from "node:child_process";

const args=process.argv.slice(2);
const separator=args.indexOf("--");
if (args[0] !== "--env" || separator !== 2 || !args[3]) throw new Error("Usage: node scripts/run-with-env.mjs --env <private env file> -- <node script> [args]");
const contents=await fs.readFile(args[1],"utf8");
const env={...process.env};
for (const line of contents.split(/\r?\n/)) {
  const match=/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line.trim());
  if (!match) continue;
  let value=match[2].trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value=value.slice(1,-1);
  env[match[1]]=value;
}
const child=spawn(process.execPath,args.slice(separator+1),{env,stdio:"inherit",windowsHide:true});
child.on("error",()=>{console.error("Unable to start configured process");process.exitCode=1;});
child.on("exit",(code)=>{process.exitCode=code ?? 1;});
for (const signal of ["SIGINT","SIGTERM"]) process.on(signal,()=>child.kill(signal));
