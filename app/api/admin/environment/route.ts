import { NextResponse } from "next/server";
import { query } from "@/lib/database";
import { jsonError, requireAdmin } from "@/lib/http";
import { getStoreMode } from "@/lib/storeConfig";

export async function GET() {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const mode = getStoreMode();
    if (mode !== "postgres") return NextResponse.json({ mode, environment: "legacy" });
    const result = await query("select environment,schema_version,current_database() as database from ebook.platform_state where singleton");
    return NextResponse.json({ mode, environment: result.rows[0].environment, database: result.rows[0].database, schemaVersion: result.rows[0].schema_version });
  } catch (error) { return jsonError(error, 503); }
}
