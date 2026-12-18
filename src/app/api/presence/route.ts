import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ ok: false }, { status: 401 });
    }

    let mapOpen = false;
    let radarActive = true;
    try {
      const body = await req.json();
      mapOpen = Boolean(body?.map_open);
      if (typeof body?.radar_active === "boolean") {
        radarActive = body.radar_active;
      }
    } catch {
      // body opsional
    }

    if (!radarActive) {
      return NextResponse.json({ ok: true, skipped: true });
    }

    const now = new Date();
    const db = getDb();
    await db
      .update(users)
      .set(
        mapOpen
          ? { last_seen_at: now, last_map_at: now }
          : { last_seen_at: now }
      )
      .where(eq(users.id, currentUser.id));

    return NextResponse.json({ ok: true, timestamp: now.toISOString() });
  } catch (error) {
    console.error("POST /api/presence error:", error);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
