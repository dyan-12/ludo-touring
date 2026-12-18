import { and, eq, inArray, or } from "drizzle-orm";
import { getDb } from "@/db";
import { tourParticipants, tours, users } from "@/db/schema";

/**
 * Menyimpan koordinat GPS terbaru milik user ke tabel users (status online/map)
 * serta seluruh rombongan touring aktif (upcoming / ongoing) yang diikuti.
 */
export async function recordUserRadarLocation(params: {
  userId: number;
  lat: number;
  lng: number;
  mapOpen?: boolean;
}) {
  const now = new Date();
  const db = getDb();

  await db
    .update(users)
    .set(
      params.mapOpen
        ? {
            last_seen_at: now,
            last_map_at: now,
            lat: params.lat,
            lng: params.lng,
          }
        : {
            last_seen_at: now,
            lat: params.lat,
            lng: params.lng,
          }
    )
    .where(eq(users.id, params.userId));

  const activeTours = await db
    .select({ id: tours.id })
    .from(tours)
    .where(or(eq(tours.status, "ongoing"), eq(tours.status, "upcoming")));

  const activeTourIds = activeTours.map((t) => t.id);
  if (activeTourIds.length === 0) {
    return { updated: 0, syncedAt: now.toISOString() };
  }

  const updatedRows = await db
    .update(tourParticipants)
    .set({
      lat: params.lat,
      lng: params.lng,
      updated_at: now,
    })
    .where(
      and(
        eq(tourParticipants.user_id, params.userId),
        inArray(tourParticipants.tour_id, activeTourIds)
      )
    )
    .returning({ id: tourParticipants.id });

  return { updated: updatedRows.length, syncedAt: now.toISOString() };
}

/**
 * Memperbarui status online (last_seen_at / last_map_at & updated_at touring aktif)
 * tanpa menimpa koordinat GPS terakhir ketika perangkat sedang menunggu sinyal GPS.
 */
export async function recordUserRadarKeepAlive(params: {
  userId: number;
  mapOpen?: boolean;
}) {
  const now = new Date();
  const db = getDb();

  await db
    .update(users)
    .set(
      params.mapOpen
        ? { last_seen_at: now, last_map_at: now }
        : { last_seen_at: now }
    )
    .where(eq(users.id, params.userId));

  const activeTours = await db
    .select({ id: tours.id })
    .from(tours)
    .where(or(eq(tours.status, "ongoing"), eq(tours.status, "upcoming")));

  const activeTourIds = activeTours.map((t) => t.id);
  if (activeTourIds.length === 0) {
    return { updated: 0, syncedAt: now.toISOString() };
  }

  const updatedRows = await db
    .update(tourParticipants)
    .set({ updated_at: now })
    .where(
      and(
        eq(tourParticipants.user_id, params.userId),
        inArray(tourParticipants.tour_id, activeTourIds)
      )
    )
    .returning({ id: tourParticipants.id });

  return { updated: updatedRows.length, syncedAt: now.toISOString() };
}

/**
 * Menandai user & seluruh kepesertaan touring aktif menjadi Offline (lingkaran peta merah) seketika
 * saat tombol "Akhiri Radar Touring" / "Hentikan Live Radar" / "Jeda Radar" ditekan.
 */
export async function recordUserRadarOffline(params: { userId: number }) {
  const now = new Date();
  const offlineAt = new Date(now.getTime() - 60 * 60 * 1000);
  const db = getDb();

  await db
    .update(users)
    .set({
      last_seen_at: null,
      last_map_at: null,
    })
    .where(eq(users.id, params.userId));

  const updatedRows = await db
    .update(tourParticipants)
    .set({ updated_at: offlineAt })
    .where(eq(tourParticipants.user_id, params.userId))
    .returning({ id: tourParticipants.id });

  return { updated: updatedRows.length, syncedAt: now.toISOString() };
}
