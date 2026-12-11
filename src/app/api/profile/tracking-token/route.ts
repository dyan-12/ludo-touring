import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { generateTrackingToken, getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Silakan login terlebih dahulu." }, { status: 401 });
    }

    const nextToken = generateTrackingToken();
    const db = getDb();
    await db
      .update(users)
      .set({ tracking_token: nextToken })
      .where(eq(users.id, currentUser.id));

    return NextResponse.json({ tracking_token: nextToken });
  } catch (error) {
    console.error("POST /api/profile/tracking-token error:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui token radar." },
      { status: 500 }
    );
  }
}
