import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { recordUserRadarLocation } from "@/lib/radarSync";
import { cleanText, parseCoordinate } from "@/lib/validators";

export const dynamic = "force-dynamic";

async function handleTraccar(
  tokenRaw: string,
  latRaw: unknown,
  lngRaw: unknown
) {
  const token = cleanText(tokenRaw, 64);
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

  const lat = parseCoordinate(latRaw, -90, 90);
  const lng = parseCoordinate(lngRaw, -180, 180);

  if (lat !== null && lng !== null) {
    await recordUserRadarLocation({
      userId: user.id,
      lat,
      lng,
      mapOpen: true,
    });
  }

  return new NextResponse("OK", { status: 200 });
}

export async function GET(
  req: Request,
  { params }: { params: { token: string } }
) {
  try {
    const { searchParams } = new URL(req.url);
    return await handleTraccar(
      params.token,
      searchParams.get("lat"),
      searchParams.get("lon") ?? searchParams.get("lng")
    );
  } catch (error) {
    console.error("GET /api/radar/traccar/[token] error:", error);
    return NextResponse.json({ error: "Error Traccar" }, { status: 500 });
  }
}

export async function POST(
  req: Request,
  { params }: { params: { token: string } }
) {
  try {
    const { searchParams } = new URL(req.url);
    let lat: unknown = searchParams.get("lat");
    let lng: unknown = searchParams.get("lon") ?? searchParams.get("lng");

    if (lat === null || lng === null) {
      const contentType = req.headers.get("content-type") ?? "";
      if (contentType.includes("application/json")) {
        const body = await req.json();
        lat = body?.lat ?? body?.location?.coords?.latitude ?? lat;
        lng = body?.lon ?? body?.lng ?? body?.location?.coords?.longitude ?? lng;
      } else {
        const text = await req.text();
        const form = new URLSearchParams(text);
        lat = form.get("lat") ?? lat;
        lng = form.get("lon") ?? form.get("lng") ?? lng;
      }
    }

    return await handleTraccar(params.token, lat, lng);
  } catch (error) {
    console.error("POST /api/radar/traccar/[token] error:", error);
    return NextResponse.json({ error: "Error Traccar" }, { status: 500 });
  }
}
