import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { tourParticipants, tours } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import {
  getTourAccessContext,
  loadTourFinance,
  loadTourParticipantsDetailed,
} from "@/lib/tourAccess";
import {
  cleanText,
  isValidTourStatus,
  parseCoordinate,
  parsePositiveInt,
} from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json(
        { error: "Silakan login terlebih dahulu." },
        { status: 401 }
      );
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
        {
          error:
            "Hanya member yang sudah diverifikasi ikut touring ini yang dapat membuka detail & Live Radar.",
          access_denied: true,
          join_status: access.myParticipant?.approval_status ?? "none",
          tour_preview: access.tour,
        },
        { status: 403 }
      );
    }

    const [{ approved, pending }, finance] = await Promise.all([
      loadTourParticipantsDetailed(tourId),
      loadTourFinance(tourId),
    ]);

    return NextResponse.json({
      tour: access.tour,
      participants: approved,
      pending_participants: access.isCreatorOrAdmin ? pending : [],
      expenses: finance.expenses,
      contributions: finance.contributions,
      personal_expenses: finance.personal_expenses,
      settlement: finance.settlement,
    });
  } catch (error) {
    console.error("GET /api/tours/[id] error:", error);
    return NextResponse.json(
      { error: "Gagal memuat detail touring." },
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
    const hasDestinationPatch =
      body?.dest_lat !== undefined || body?.dest_lng !== undefined;
    const hasMeetingPatch =
      body?.meeting_lat !== undefined || body?.meeting_lng !== undefined;
    const hasReturnModePatch = typeof body?.return_mode === "boolean";
    const hasStatusPatch = body?.status !== undefined;

    if (
      !hasDestinationPatch &&
      !hasMeetingPatch &&
      !hasReturnModePatch &&
      !hasStatusPatch
    ) {
      return NextResponse.json(
        { error: "Tidak ada data pembaruan yang dikirim." },
        { status: 400 }
      );
    }

    if (hasStatusPatch && !isValidTourStatus(body?.status)) {
      return NextResponse.json(
        { error: "Status touring tidak valid." },
        { status: 400 }
      );
    }

    const db = getDb();
    const [existing] = await db
      .select({ id: tours.id, created_by: tours.created_by })
      .from(tours)
      .where(eq(tours.id, tourId))
      .limit(1);

    if (!existing) {
      return NextResponse.json(
        { error: "Jadwal touring tidak ditemukan." },
        { status: 404 }
      );
    }

    const isCreatorOrAdmin =
      existing.created_by === currentUser.id || currentUser.role === "admin";

    const [myParticipant] = await db
      .select({ role: tourParticipants.role })
      .from(tourParticipants)
      .where(
        and(
          eq(tourParticipants.tour_id, tourId),
          eq(tourParticipants.user_id, currentUser.id),
          eq(tourParticipants.approval_status, "approved")
        )
      )
      .limit(1);

    const isRoadCaptain = myParticipant?.role === "Road Captain";

    const updates: {
      status?: string;
      dest_lat?: number | null;
      dest_lng?: number | null;
      destination?: string;
      meeting_lat?: number | null;
      meeting_lng?: number | null;
      meeting_point?: string;
      return_mode?: boolean;
    } = {};

    if (hasStatusPatch) {
      const canFinishAsRoadCaptain =
        isRoadCaptain && body.status === "completed";
      if (!isCreatorOrAdmin && !canFinishAsRoadCaptain) {
        return NextResponse.json(
          {
            error:
              "Hanya Road Captain, Pembuat Acara, atau Admin yang berhak mengubah status touring.",
          },
          { status: 403 }
        );
      }
      updates.status = body.status;
      if (body.status === "completed" && !hasReturnModePatch) {
        updates.return_mode = false;
      }
    }

    if (hasDestinationPatch) {
      if (!isRoadCaptain) {
        return NextResponse.json(
          {
            error:
              "Hanya Road Captain yang berhak menentukan titik lokasi tujuan di peta.",
          },
          { status: 403 }
        );
      }

      const destLat = parseCoordinate(body?.dest_lat, -90, 90);
      const destLng = parseCoordinate(body?.dest_lng, -180, 180);
      if (destLat === null || destLng === null) {
        return NextResponse.json(
          { error: "Koordinat titik tujuan tidak valid." },
          { status: 400 }
        );
      }
      updates.dest_lat = destLat;
      updates.dest_lng = destLng;
      const nextLabel = cleanText(body?.destination, 160);
      if (nextLabel) {
        updates.destination = nextLabel;
      }
    }

    if (hasMeetingPatch) {
      if (!isRoadCaptain && !isCreatorOrAdmin) {
        return NextResponse.json(
          {
            error:
              "Hanya Road Captain yang berhak menentukan titik kumpul di peta.",
          },
          { status: 403 }
        );
      }

      const meetingLat = parseCoordinate(body?.meeting_lat, -90, 90);
      const meetingLng = parseCoordinate(body?.meeting_lng, -180, 180);
      if (meetingLat === null || meetingLng === null) {
        return NextResponse.json(
          { error: "Koordinat titik kumpul tidak valid." },
          { status: 400 }
        );
      }
      updates.meeting_lat = meetingLat;
      updates.meeting_lng = meetingLng;
      const nextMeetingLabel = cleanText(body?.meeting_point, 160);
      if (nextMeetingLabel) {
        updates.meeting_point = nextMeetingLabel;
      }
    }

    if (hasReturnModePatch) {
      if (!isRoadCaptain) {
        return NextResponse.json(
          {
            error:
              "Hanya Road Captain yang dapat mengaktifkan arah pulang ke titik kumpul.",
          },
          { status: 403 }
        );
      }
      updates.return_mode = Boolean(body.return_mode);
    }

    const [updated] = await db
      .update(tours)
      .set(updates)
      .where(eq(tours.id, tourId))
      .returning();

    return NextResponse.json({ tour: updated });
  } catch (error) {
    console.error("PATCH /api/tours/[id] error:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui status touring." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: Request,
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

    const db = getDb();
    const [existing] = await db
      .select({ id: tours.id, created_by: tours.created_by })
      .from(tours)
      .where(eq(tours.id, tourId))
      .limit(1);

    if (!existing) {
      return NextResponse.json({ error: "Jadwal touring tidak ditemukan." }, { status: 404 });
    }
    if (existing.created_by !== currentUser.id && currentUser.role !== "admin") {
      return NextResponse.json(
        { error: "Hanya Pembuat Acara atau Admin yang dapat menghapus jadwal touring." },
        { status: 403 }
      );
    }

    await db.delete(tours).where(eq(tours.id, tourId));
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/tours/[id] error:", error);
    return NextResponse.json(
      { error: "Gagal menghapus jadwal touring." },
      { status: 500 }
    );
  }
}
