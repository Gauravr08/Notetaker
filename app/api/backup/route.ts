import { sqlite, snapshot } from "@/db";
import { readFileSync, unlinkSync } from "node:fs";
import { connection } from "next/server";
export async function GET() {
  await connection();
  const path = snapshot(sqlite.native,true);
  try {
    return new Response(readFileSync(path), {headers:{
      "Content-Disposition": "attachment; filename=folio.db",
      "Cache-Control":"no-store", "Content-Type":"application/octet-stream"
    }});
  } finally { unlinkSync(path); }
}
