import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { tourParticipants, users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import {
  getTourAccessContext,
  loadTourParticipantsDetailed,
} from "@/lib/tourAccess";
import {
  cleanText,
  isNonZeroCoordinatePair,
  parseCoordinate,
  parsePositiveInt,
} from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function GET(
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

    const access = await getTourAccessContext(tourId, currentUser);
    if (!access.found) {
      return NextResponse.json({ error: "Jadwal touring tidak ditemukan." }, { status: 404 });
    }
    if (!access.allowed) {
      return NextResponse.json(
        { error: "Hanya member yang tergabung di touring ini yang bisa mengakses Live Radar." },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const includeAvatars = searchParams.get("avatars") === "1";

    const { approved } = await loadTourParticipantsDetailed(tourId, {
      includeAvatars,
    });
    return NextResponse.json({
      participants: approved,
      avatars_omitted: !includeAvatars,
      tour_target: {
        status: access.tour.status,
        destination: access.tour.destination,
        dest_lat: access.tour.dest_lat,
        dest_lng: access.tour.dest_lng,
        meeting_point: access.tour.meeting_point,
        meeting_lat: access.tour.meeting_lat,
        meeting_lng: access.tour.meeting_lng,
        return_mode: access.tour.return_mode,
      },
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
    const rawLat = parseCoordinate(body?.lat, -90, 90);
    const rawLng = parseCoordinate(body?.lng, -180, 180);
    const validCoords = isNonZeroCoordinatePair(rawLat, rawLng);
    const lat = validCoords ? rawLat : null;
    const lng = validCoords ? rawLng : null;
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

    if (!existing || existing.approval_status !== "approved") {
      return NextResponse.json(
        {
          error:
            "Anda harus tergabung & terverifikasi Admin pada rombongan ini untuk mengirim Radar/SOS.",
        },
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

    if (lat !== null && lng !== null) {
      await db
        .update(users)
        .set({
          lat,
          lng,
          last_seen_at: updateFields.updated_at,
          last_map_at: updateFields.updated_at,
        })
        .where(eq(users.id, currentUser.id));
    }

    return NextResponse.json({ participant: updated });
  } catch (error) {
    console.error("PATCH /api/tours/[id]/radar error:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui lokasi atau status SOS." },
      { status: 500 }
    );
  }
}
