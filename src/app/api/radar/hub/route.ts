import { NextRequest, NextResponse } from "next/server";
import { asc, desc, isNotNull } from "drizzle-orm";
import { getDb } from "@/db";
import { tourParticipants, users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { isParticipantOnline } from "@/lib/tourAccess";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Silakan login terlebih dahulu." }, { status: 401 });
    }

    const q = (req.nextUrl.searchParams.get("q") ?? "").trim().toLowerCase();
    const db = getDb();

    const allUsers = await db
      .select({
        id: users.id,
        name: users.name,
        username: users.username,
        email: users.email,
        motor_type: users.motor_type,
        phone: users.phone,
        avatar_url: users.avatar_url,
        lat: users.lat,
        lng: users.lng,
        last_seen_at: users.last_seen_at,
        last_map_at: users.last_map_at,
      })
      .from(users)
      .orderBy(desc(users.last_map_at), desc(users.last_seen_at), asc(users.name));

    const participantLocs = await db
      .select({
        user_id: tourParticipants.user_id,
        lat: tourParticipants.lat,
        lng: tourParticipants.lng,
        updated_at: tourParticipants.updated_at,
      })
      .from(tourParticipants)
      .where(isNotNull(tourParticipants.lat))
      .orderBy(desc(tourParticipants.updated_at));

    const fallbackLocMap = new Map<
      number,
      { lat: number; lng: number; updated_at: Date }
    >();
    for (const loc of participantLocs) {
      if (loc.lat !== null && loc.lng !== null && !fallbackLocMap.has(loc.user_id)) {
        fallbackLocMap.set(loc.user_id, {
          lat: loc.lat,
          lng: loc.lng,
          updated_at: loc.updated_at,
        });
      }
    }

    const enriched = allUsers
      .map((u) => {
        const fallback = fallbackLocMap.get(u.id);
        const lat = u.lat ?? fallback?.lat ?? null;
        const lng = u.lng ?? fallback?.lng ?? null;
        const latestLocationAt =
          u.last_map_at ?? u.last_seen_at ?? fallback?.updated_at ?? null;
        const isOnline = isParticipantOnline({
          last_seen_at: u.last_seen_at,
          last_map_at: u.last_map_at,
          updated_at: fallback?.updated_at ?? null,
        });

        return {
          id: u.id,
          name: u.name,
          username: u.username,
          email: u.email,
          motor_type: u.motor_type,
          phone: u.phone,
          avatar_url: u.avatar_url,
          lat,
          lng,
          is_online: isOnline,
          last_seen_at: u.last_seen_at,
          last_map_at: u.last_map_at,
          latest_location_at: latestLocationAt,
        };
      })
      .filter((u) => {
        if (!q) return true;
        return (
          u.email.toLowerCase().includes(q) ||
          (u.username ?? "").toLowerCase().includes(q) ||
          u.name.toLowerCase().includes(q) ||
          u.phone.toLowerCase().includes(q)
        );
      });

    return NextResponse.json({
      members: enriched,
      synced_at: new Date().toISOString(),
    });
  } catch (err) {
    console.error("GET /api/radar/hub error:", err);
    return NextResponse.json(
      { error: "Gagal memuat data Hub Pencari." },
      { status: 500 }
    );
  }
}
