import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import {
  recordUserRadarKeepAlive,
  recordUserRadarLocation,
  recordUserRadarOffline,
} from "@/lib/radarSync";
import { cleanText, isNonZeroCoordinatePair, parseCoordinate } from "@/lib/validators";

export const dynamic = "force-dynamic";

/**
 * Endpoint global untuk memperbarui koordinat GPS & status online user.
 * Mendukung cookie sesi web maupun `tracking_token` dari Android Capacitor Background Geolocation.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const rawLat = parseCoordinate(body?.lat, -90, 90);
    const rawLng = parseCoordinate(body?.lng, -180, 180);
    const validPair = isNonZeroCoordinatePair(rawLat, rawLng);
    let lat = validPair ? rawLat : null;
    let lng = validPair ? rawLng : null;
    const mapOpen = Boolean(body?.map_open);
    const keepAlive = Boolean(body?.keep_alive);
    const goOffline = Boolean(body?.offline);

    let flushedCount = 0;
    if (Array.isArray(body?.points) && body.points.length > 0) {
      const validPoints: Array<{ lat: number; lng: number; ts: number }> = [];
      for (const item of body.points.slice(0, 100)) {
        const pLat = parseCoordinate(item?.lat, -90, 90);
        const pLng = parseCoordinate(item?.lng, -180, 180);
        if (pLat !== null && pLng !== null && isNonZeroCoordinatePair(pLat, pLng)) {
          const tsNum = Number(item?.ts ?? 0);
          validPoints.push({
            lat: pLat,
            lng: pLng,
            ts: Number.isFinite(tsNum) && tsNum > 0 ? tsNum : 0,
          });
        }
      }
      if (validPoints.length > 0) {
        validPoints.sort((a, b) => a.ts - b.ts);
        const newest = validPoints[validPoints.length - 1];
        lat = newest.lat;
        lng = newest.lng;
        flushedCount = validPoints.length;
      }
    }

    if ((lat === null || lng === null) && !keepAlive && !goOffline) {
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

    if (goOffline) {
      const offRes = await recordUserRadarOffline({ userId });
      return NextResponse.json({
        ok: true,
        offline: true,
        updated: offRes.updated,
        synced_at: offRes.syncedAt,
      });
    }

    const result =
      lat !== null && lng !== null
        ? await recordUserRadarLocation({
            userId,
            lat,
            lng,
            mapOpen,
          })
        : await recordUserRadarKeepAlive({
            userId,
            mapOpen,
          });

    return NextResponse.json({
      ok: true,
      updated: result.updated,
      flushed: flushedCount,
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
