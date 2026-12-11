import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { recordUserRadarLocation } from "@/lib/radarSync";
import { cleanText, parseCoordinate } from "@/lib/validators";

export const dynamic = "force-dynamic";

/**
 * Endpoint global untuk memperbarui koordinat GPS & status online user.
 * Mendukung cookie sesi web maupun `tracking_token` dari Android Capacitor Background Geolocation.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const lat = parseCoordinate(body?.lat, -90, 90);
    const lng = parseCoordinate(body?.lng, -180, 180);
    const mapOpen = Boolean(body?.map_open);

    if (lat === null || lng === null) {
      return NextResponse.json(
        { error: "Koordinat GPS tidak valid." },
        { status: 400 }
      );
    }

    let userId: number | null = null;
    const currentUser = await getCurrentUser();
    if (currentUser) {
      userId = currentUser.id;
    } else {
      const token = cleanText(
        body?.tracking_token ?? req.headers.get("x-tracking-token") ?? "",
        64
      );
      if (token) {
        const db = getDb();
        const [found] = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.tracking_token, token))
          .limit(1);
        if (found) userId = found.id;
      }
    }

    if (!userId) {
      return NextResponse.json({ ok: false, updated: 0 }, { status: 401 });
    }

    const result = await recordUserRadarLocation({
      userId,
      lat,
      lng,
      mapOpen,
    });

    return NextResponse.json({
      ok: true,
      updated: result.updated,
      synced_at: result.syncedAt,
    });
  } catch (error) {
    console.error("POST /api/radar/heartbeat error:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui heartbeat lokasi." },
      { status: 500 }
    );
  }
}
