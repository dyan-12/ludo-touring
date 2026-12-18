import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { tourParticipants, users } from "@/db/schema";
import { clearSessionCookie, getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const currentUser = await getCurrentUser();
    if (currentUser) {
      const db = getDb();
      const offlineAt = new Date(Date.now() - 60 * 60 * 1000);
      await db
        .update(users)
        .set({ last_seen_at: null, last_map_at: null })
        .where(eq(users.id, currentUser.id));
      await db
        .update(tourParticipants)
        .set({ updated_at: offlineAt })
        .where(eq(tourParticipants.user_id, currentUser.id));
    }
  } catch (error) {
    console.error("Logout status cleanup error:", error);
  }

  clearSessionCookie();
  return NextResponse.json({ ok: true });
}
