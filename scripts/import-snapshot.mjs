import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const TABLES = ["course_catalog","courses","materials","events","event_students","access_logs","student_sessions"];
const COLUMNS = {
  course_catalog: ["code","title","days","price","is_active","updated_at"],
  courses: ["id","course_code","title","version","days","price","description","created_at"],
  materials: ["id","course_id","title","file_name","file_path","sort_order","created_at"],
  events: ["id","course_id","title","city","venue","starts_at","ends_at","password","manual_status","created_at"],
  event_students: ["id","event_id","phone","name","note","created_at"],
  access_logs: ["id","event_id","phone","session_id","material_id","action","ip","user_agent","created_at"],
  student_sessions: ["id","event_id","phone","session_id","created_at"]
};
const sha = (value) => crypto.createHash("sha256").update(value).digest("hex");
const stableId = (prefix, value) => prefix + "_" + sha(value).slice(0,32);
function argument(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}
function connection() {
  const url = process.env.DATABASE_URL;
  const environment = process.env.APP_ENV;
  if (!url || !["test","production"].includes(environment)) throw new Error("Set DATABASE_URL and APP_ENV explicitly");
  const expected = environment === "test" ? "db_materials_test" : "db_materials";
  if (decodeURIComponent(new URL(url).pathname.slice(1)) !== expected) throw new Error("Database name does not match APP_ENV");
  return { url,environment,expected };
}
async function insert(client, table, columns, row) {
  const placeholders = columns.map((_, index) => "$" + (index + 1)).join(",");
  await client.query(`insert into ${table} (${columns.join(",")}) values (${placeholders})`, columns.map((key) => row[key] ?? null));
}
async function loadSnapshot(filename) {
  const bytes = await fs.readFile(filename);
  const snapshot = JSON.parse(bytes.toString("utf8"));
  if (snapshot.format_version !== 1 || !Number.isFinite(new Date(snapshot.exported_at).getTime())) throw new Error("Unsupported snapshot format");
  for (const table of TABLES) if (!Array.isArray(snapshot.tables?.[table])) throw new Error("Missing business table: " + table);
  if (!snapshot.files || typeof snapshot.files !== "object") throw new Error("Missing private PDF manifest");
  return { snapshot,digest:sha(bytes) };
}
async function validateFiles(snapshot) {
  const root = path.resolve(process.env.PRIVATE_UPLOAD_ROOT || "private_uploads");
  const realRoot = await fs.realpath(root);
  const checked = new Map();
  for (const material of snapshot.tables.materials) {
    const file = snapshot.files[material.id];
    const key = file?.storage_key;
    if (typeof key !== "string" || !key.startsWith("reading/") || key.includes("\\") || key.split("/").some((part) => !part || part === "." || part === "..")) {
      throw new Error("Invalid or missing reading PDF storage key");
    }
    if (checked.has(key)) {
      const known = checked.get(key);
      if (known.sha256 !== file.sha256 || known.byte_size !== file.byte_size) throw new Error("Conflicting PDF manifest entries");
      continue;
    }
    const filename = await fs.realpath(path.resolve(root,...key.split("/")));
    const relative = path.relative(realRoot, filename);
    if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("PDF resolves outside private upload root");
    const bytes = await fs.readFile(filename);
    if (bytes.length !== file.byte_size || sha(bytes) !== file.sha256 || !bytes.subarray(0,1024).includes(Buffer.from("%PDF-"))) {
      throw new Error("PDF integrity verification failed");
    }
    checked.set(key,file);
  }
  return checked.size;
}
function expectedRows(snapshot, table) {
  return snapshot.tables[table].map((original) => {
    const row = Object.fromEntries(COLUMNS[table].map((column) => [column,original[column] ?? null]));
    if (table === "courses") row.version = row.version || row.description || "";
    if (table === "materials") row.file_path = snapshot.files[row.id].storage_key;
    return row;
  });
}
function comparable(value,column) {
  if (value === undefined || value === null) return null;
  if (["days","price","sort_order"].includes(column)) return Number(value);
  if (column.endsWith("_at")) {
    const text = value instanceof Date ? value.toISOString() : value;
    const fraction = /\.(\d+)/.exec(text)?.[1] || "";
    return new Date(text).toISOString().replace("Z",fraction.padEnd(6,"0").slice(3,6)+"Z");
  }
  return value;
}
export async function verifySnapshot(client,snapshot) {
  const results = {};
  for (const table of TABLES) {
    let sql;
    if (table === "materials") {
      sql = `select coalesce(json_agg(t),'[]'::json) as rows from (select m.id,m.course_id,m.title,m.file_name,
        f.storage_key as file_path,m.sort_order,m.created_at from ebook.materials m join library.files f on f.id=m.library_file_id) t`;
    } else {
      sql = `select coalesce(json_agg(t),'[]'::json) as rows from (select ${COLUMNS[table].join(",")} from ebook.${table}) t`;
    }
    const actual = (await client.query(sql)).rows[0].rows;
    const expected = expectedRows(snapshot,table);
    if (actual.length !== expected.length) throw new Error("Row count mismatch for " + table);
    const key = table === "course_catalog" ? "code" : "id";
    const byId = new Map(actual.map((row) => [row[key],row]));
    for (const row of expected) {
      const saved = byId.get(row[key]);
      if (!saved || COLUMNS[table].some((column) => comparable(saved[column],column) !== comparable(row[column],column))) {
        throw new Error("Business field verification failed for " + table);
      }
    }
    results[table] = actual.length;
  }
  const dangling = await client.query(`select count(*)::int as count from ebook.courses c left join library.versions v on v.id=c.library_version_id
    where v.id is null or v.kind<>'reading'`);
  if (dangling.rows[0].count !== 0) throw new Error("Course edition link validation failed");
  return results;
}
export async function importSnapshot(filename, { verifyOnly = false } = {}) {
  const settings = connection();
  const {snapshot,digest} = await loadSnapshot(filename);
  if (!verifyOnly && settings.environment === "production" &&
    (argument("--confirm-production") !== "db_materials" || snapshot.consistency !== "writes_paused")) {
    throw new Error("Production import requires a writes-paused snapshot and --confirm-production db_materials");
  }
  const fileCount = await validateFiles(snapshot);
  const client = new pg.Client({connectionString:settings.url,application_name:"materials-migration",statement_timeout:30000});
  await client.connect();
  try {
    const marker = await client.query("select environment,current_database() as database from ebook.platform_state where singleton");
    if (marker.rows[0]?.environment !== settings.environment || marker.rows[0]?.database !== settings.expected) throw new Error("Database environment marker mismatch");
    if (verifyOnly) return {status:"verified",counts:await verifySnapshot(client,snapshot),verified_pdf_files:fileCount};
    await client.query("begin");
    try {
      await client.query("select pg_advisory_xact_lock(20261210,2)");
      const prior = await client.query("select id from ebook.migration_batches where source_digest=$1",[digest]);
      if (prior.rows.length) {
        const counts=await verifySnapshot(client,snapshot);
        await client.query("commit");
        return {status:"already_imported",counts,verified_pdf_files:fileCount};
      }
      for (const table of TABLES) {
        if ((await client.query(`select 1 from ebook.${table} limit 1`)).rows.length) throw new Error("Target business tables must be empty; refusing to overwrite " + table);
      }
      for (const table of ["textbooks","versions","files","version_files"]) {
        if ((await client.query(`select 1 from library.${table} limit 1`)).rows.length) throw new Error("Target shared library must be empty");
      }
      for (const row of expectedRows(snapshot,"course_catalog")) await insert(client,"ebook.course_catalog",COLUMNS.course_catalog,row);
      const bookIds = new Map();
      for (const original of expectedRows(snapshot,"courses")) {
        const code=original.course_code.trim().toUpperCase().replace(/\s+/g,"");
        if (!code || !/^\d{2}\.\d{2}\.\d{2}$/.test(original.version)) throw new Error("Source course code/version requires review before import");
        if (!bookIds.has(code)) {
          const bookId=stableId("book",code); bookIds.set(code,bookId);
          await insert(client,"library.textbooks",["id","course_code","title","created_at"],{id:bookId,course_code:code,title:original.title,created_at:original.created_at});
        }
        const versionId=stableId("edition",original.id);
        await insert(client,"library.versions",["id","textbook_id","kind","version_name","status","created_at"],
          {id:versionId,textbook_id:bookIds.get(code),kind:"reading",version_name:original.version,status:"published",created_at:original.created_at});
        await insert(client,"ebook.courses",[...COLUMNS.courses,"library_version_id"],{...original,library_version_id:versionId});
      }
      const insertedFiles=new Set();
      for (const original of expectedRows(snapshot,"materials")) {
        const file=snapshot.files[original.id];
        const fileId=stableId("asset",file.storage_key);
        if (!insertedFiles.has(fileId)) {
          await insert(client,"library.files",["id","kind","storage_key","file_name","byte_size","sha256","page_count","created_at"],
            {id:fileId,kind:"reading",storage_key:file.storage_key,file_name:original.file_name,byte_size:file.byte_size,sha256:file.sha256,page_count:file.page_count ?? null,created_at:original.created_at});
          insertedFiles.add(fileId);
        }
        await insert(client,"ebook.materials",["id","course_id","title","file_name","sort_order","created_at","library_file_id"],{...original,library_file_id:fileId});
        await insert(client,"library.version_files",["id","version_id","file_id","kind","material_id","title","sort_order","created_at"],
          {id:stableId("link",original.id),version_id:stableId("edition",original.course_id),file_id:fileId,kind:"reading",material_id:original.id,title:original.title,sort_order:original.sort_order,created_at:original.created_at});
      }
      for (const table of ["events","event_students","access_logs","student_sessions"]) {
        for (const row of expectedRows(snapshot,table)) await insert(client,"ebook."+table,COLUMNS[table],row);
      }
      const counts=await verifySnapshot(client,snapshot);
      await insert(client,"ebook.migration_batches",["id","source_kind","source_exported_at","source_digest","row_counts"],
        {id:stableId("batch",digest),source_kind:"supabase",source_exported_at:snapshot.exported_at,source_digest:digest,row_counts:JSON.stringify(counts)});
      await client.query("commit");
      return {status:"imported",counts,verified_pdf_files:fileCount};
    } catch(error) { await client.query("rollback"); throw error; }
  } finally { await client.end(); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const filename=argument("--snapshot");
  if (!filename) throw new Error("Usage: node --env-file=<private env> scripts/import-snapshot.mjs --snapshot <private snapshot> [--verify-only]");
  importSnapshot(filename,{verifyOnly:process.argv.includes("--verify-only")}).then((result)=>console.log(JSON.stringify(result))).catch((error)=>{
    console.error("Migration failed:",error.message); process.exitCode=1;
  });
}
