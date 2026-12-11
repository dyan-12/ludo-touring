import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { recordUserRadarLocation } from "@/lib/radarSync";
import { cleanText, parseCoordinate } from "@/lib/validators";

export const dynamic = "force-dynamic";

/**
 * Webhook HTTP Mode untuk aplikasi iPhone/Android OwnTracks.
 * URL: https://ludo-touring.vercel.app/api/radar/owntracks/<tracking_token>
 */
export async function POST(
  req: Request,
  { params }: { params: { token: string } }
) {
  try {
    const token = cleanText(params.token, 64);
    if (!token) {
      return NextResponse.json({ error: "Token tidak valid." }, { status: 400 });
    }

    const db = getDb();
    const [user] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.tracking_token, token))
      .limit(1);

    if (!user) {
      return NextResponse.json({ error: "Token rider tidak ditemukan." }, { status: 401 });
    }

    const body = await req.json();
    // OwnTracks mengirim berbagai tipe event (_type: "location", "transition", "lwt", dll.)
    if (body?._type && body._type !== "location") {
      return NextResponse.json([]);
    }

    const lat = parseCoordinate(body?.lat, -90, 90);
    const lng = parseCoordinate(body?.lon ?? body?.lng, -180, 180);

    if (lat === null || lng === null) {
      return NextResponse.json([]);
    }

    await recordUserRadarLocation({
      userId: user.id,
      lat,
      lng,
      mapOpen: true,
    });

    // OwnTracks HTTP Mode mengharapkan JSON array kosong [] (atau array friend locations)
    return NextResponse.json([]);
  } catch (error) {
    console.error("POST /api/radar/owntracks/[token] error:", error);
    return NextResponse.json({ error: "Gagal memproses lokasi OwnTracks." }, { status: 500 });
  }
}
