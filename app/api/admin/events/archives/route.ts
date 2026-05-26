import { NextResponse } from "next/server";
import { jsonError, requireAdmin } from "@/lib/http";
import { deleteArchivedEvents } from "@/lib/store";

export async function DELETE() {
  const auth = await requireAdmin();
  if ("error" in auth) return auth.error;
  try {
    const count = await deleteArchivedEvents();
    return NextResponse.json({ count });
  } catch (error) {
    return jsonError(error);
  }
}
