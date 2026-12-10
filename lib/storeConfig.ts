export type StoreMode = "local" | "supabase" | "postgres";
export type AppEnvironment = "test" | "production";

export function getStoreMode(): StoreMode {
  const explicit = process.env.DATA_STORE_MODE;
  if (explicit && !["local", "supabase", "postgres"].includes(explicit)) {
    throw new Error("DATA_STORE_MODE 必须为 local、supabase 或 postgres");
  }
  const mode = explicit || (process.env.DATABASE_URL ? "postgres" :
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY ? "supabase" : "local");
  if (mode === "postgres" && !process.env.DATABASE_URL) throw new Error("PostgreSQL 模式缺少 DATABASE_URL");
  if (mode === "supabase" && (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY)) {
    throw new Error("Supabase 模式缺少连接配置");
  }
  if (!explicit && mode === "local" && process.env.NODE_ENV === "production") {
    throw new Error("生产运行必须明确配置数据源，不会自动切换到本地 JSON");
  }
  return mode as StoreMode;
}

export function postgresSettings() {
  const connectionString = process.env.DATABASE_URL;
  const environment = process.env.APP_ENV;
  if (!connectionString) throw new Error("缺少 DATABASE_URL");
  if (environment !== "test" && environment !== "production") throw new Error("PostgreSQL 模式必须设置 APP_ENV=test 或 production");
  const expectedName = environment === "test" ? "db_materials_test" : "db_materials";
  let database: string;
  try { database = decodeURIComponent(new URL(connectionString).pathname.slice(1)); }
  catch { throw new Error("DATABASE_URL 格式无效"); }
  if (database !== expectedName) throw new Error(`当前环境只能连接 ${expectedName}`);
  return { connectionString, environment: environment as AppEnvironment, expectedName };
}
