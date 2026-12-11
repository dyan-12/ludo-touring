import { and, eq, inArray, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { tourParticipants, tours } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { parseCoordinate } from "@/lib/validators";

export const dynamic = "force-dynamic";

/**
 * Endpoint global untuk memperbarui koordinat GPS user ke seluruh jadwal touring aktif (upcoming / ongoing) yang diikuti.
 */
export async function POST(req: Request) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ ok: false, updated: 0 }, { status: 401 });
    }

    const body = await req.json();
    const lat = parseCoordinate(body?.lat, -90, 90);
    const lng = parseCoordinate(body?.lng, -180, 180);

    if (lat === null || lng === null) {
      return NextResponse.json(
        { error: "Koordinat GPS tidak valid." },
        { status: 400 }
      );
    }

    const db = getDb();
    const activeTours = await db
      .select({ id: tours.id })
      .from(tours)
      .where(or(eq(tours.status, "ongoing"), eq(tours.status, "upcoming")));

    const activeTourIds = activeTours.map((t) => t.id);
    if (activeTourIds.length === 0) {
      return NextResponse.json({ ok: true, updated: 0 });
    }

    const updatedRows = await db
      .update(tourParticipants)
      .set({
        lat,
        lng,
        updated_at: new Date(),
      })
      .where(
        and(
          eq(tourParticipants.user_id, currentUser.id),
          inArray(tourParticipants.tour_id, activeTourIds)
        )
      )
      .returning({ id: tourParticipants.id });

    return NextResponse.json({
      ok: true,
      updated: updatedRows.length,
      synced_at: new Date().toISOString(),
    });
  } catch (error) {
    console.error("POST /api/radar/heartbeat error:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui heartbeat lokasi." },
      { status: 500 }
    );
  }
}
