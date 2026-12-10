import fs from "node:fs/promises";
import path from "node:path";
import pg from "pg";

const args=process.argv.slice(2);
const output=args[args.indexOf("--output")+1];
if (!args.includes("--output") || !output || !process.env.SOURCE_DATABASE_URL) {
  throw new Error("Set SOURCE_DATABASE_URL in a server-private env file and pass --output <private file>");
}
const source=new URL(process.env.SOURCE_DATABASE_URL);
for (const name of ["sslmode","sslcert","sslkey","sslrootcert"]) source.searchParams.delete(name);
const client=new pg.Client({connectionString:source.toString(),ssl:{rejectUnauthorized:true},application_name:"materials-readonly-export",statement_timeout:60000});
await client.connect();
try {
  await client.query("begin transaction isolation level repeatable read read only");
  const tables=["course_catalog","courses","materials","events","event_students","access_logs","student_sessions"];
  const fields=tables.map(table=>`'${table}',(select coalesce(jsonb_agg(t order by t.${table==="course_catalog" ? "code" : "id"}),'[]'::jsonb) from public.${table} t)`).join(",");
  const result=await client.query(`select jsonb_build_object('format_version',1,'exported_at',now(),'source_host',$1::text,
    'consistency',$2::text,'tables',jsonb_build_object(${fields}),'files','{}'::jsonb) as snapshot`,
    [source.hostname,args.includes("--writes-paused") ? "writes_paused" : "database_snapshot"]);
  await client.query("commit");
  const snapshot=result.rows[0].snapshot;
  await fs.mkdir(path.dirname(path.resolve(output)),{recursive:true,mode:0o700});
  await fs.writeFile(output,JSON.stringify(snapshot),{flag:"wx",mode:0o600});
  console.log(JSON.stringify({snapshot_written:true,consistency:snapshot.consistency,counts:Object.fromEntries(tables.map(table=>[table,snapshot.tables[table].length]))}));
} catch(error) {
  await client.query("rollback");
  console.error("Read-only source export failed:",error.code || error.name);
  process.exitCode=1;
} finally { await client.end(); }
