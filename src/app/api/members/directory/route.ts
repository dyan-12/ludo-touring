import { asc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { users } from "@/db/schema";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const db = getDb();
    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        motor_type: users.motor_type,
        plate_number: users.plate_number,
        avatar_url: users.avatar_url,
      })
      .from(users)
      .orderBy(asc(users.name));

    return NextResponse.json({ members: rows });
  } catch (error) {
    console.error("GET /api/members/directory error:", error);
    return NextResponse.json({ members: [] }, { status: 200 });
  }
}
