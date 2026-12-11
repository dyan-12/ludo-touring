import { and, asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { tourParticipants, users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { cleanText, parseCoordinate, parsePositiveInt } from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const tourId = parsePositiveInt(params.id);
    if (!tourId) {
      return NextResponse.json({ error: "ID touring tidak valid." }, { status: 400 });
    }

    const db = getDb();
    const rows = await db
      .select({
        id: tourParticipants.id,
        tour_id: tourParticipants.tour_id,
        user_id: tourParticipants.user_id,
        role: tourParticipants.role,
        lat: tourParticipants.lat,
        lng: tourParticipants.lng,
        is_sos: tourParticipants.is_sos,
        sos_message: tourParticipants.sos_message,
        updated_at: tourParticipants.updated_at,
        name: users.name,
        motor_type: users.motor_type,
        phone: users.phone,
      })
      .from(tourParticipants)
      .innerJoin(users, eq(tourParticipants.user_id, users.id))
      .where(eq(tourParticipants.tour_id, tourId))
      .orderBy(asc(tourParticipants.id));

    return NextResponse.json({
      participants: rows,
      synced_at: new Date().toISOString(),
    });
  } catch (error) {
    console.error("GET /api/tours/[id]/radar error:", error);
    return NextResponse.json(
      { error: "Gagal mengambil data posisi Live Radar." },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Silakan login terlebih dahulu." }, { status: 401 });
    }

    const tourId = parsePositiveInt(params.id);
    if (!tourId) {
      return NextResponse.json({ error: "ID touring tidak valid." }, { status: 400 });
    }

    const body = await req.json();
    const lat = parseCoordinate(body?.lat, -90, 90);
    const lng = parseCoordinate(body?.lng, -180, 180);
    const hasSosField = typeof body?.is_sos === "boolean";
    const isSos = hasSosField ? Boolean(body.is_sos) : undefined;
    const sosMessage =
      isSos === true
        ? cleanText(body?.sos_message, 160) || "Butuh Bantuan Darurat"
        : isSos === false
        ? null
        : undefined;

    const db = getDb();
    const [existing] = await db
      .select()
      .from(tourParticipants)
      .where(
        and(
          eq(tourParticipants.tour_id, tourId),
          eq(tourParticipants.user_id, currentUser.id)
        )
      )
      .limit(1);

    if (!existing) {
      return NextResponse.json(
        { error: "Anda harus bergabung ke rombongan terlebih dahulu untuk mengirim Radar/SOS." },
        { status: 403 }
      );
    }

    const updateFields: {
      lat?: number | null;
      lng?: number | null;
      is_sos?: boolean;
      sos_message?: string | null;
      updated_at: Date;
    } = {
      updated_at: new Date(),
    };

    if (lat !== null && lng !== null) {
      updateFields.lat = lat;
      updateFields.lng = lng;
    }
    if (isSos !== undefined) {
      updateFields.is_sos = isSos;
      updateFields.sos_message = sosMessage ?? null;
    }

    const [updated] = await db
      .update(tourParticipants)
      .set(updateFields)
      .where(eq(tourParticipants.id, existing.id))
      .returning();

    return NextResponse.json({ participant: updated });
  } catch (error) {
    console.error("PATCH /api/tours/[id]/radar error:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui lokasi atau status SOS." },
      { status: 500 }
    );
  }
}
