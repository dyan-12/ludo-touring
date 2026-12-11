import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { tourParticipants, tours } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { isValidTourRole, parsePositiveInt } from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: Request,
  { params }: { params: { id: string; participantId: string } }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Silakan login terlebih dahulu." }, { status: 401 });
    }

    const tourId = parsePositiveInt(params.id);
    const participantId = parsePositiveInt(params.participantId);
    if (!tourId || !participantId) {
      return NextResponse.json({ error: "Parameter tidak valid." }, { status: 400 });
    }

    const body = await req.json();
    if (!isValidTourRole(body?.role)) {
      return NextResponse.json({ error: "Peran rombongan tidak valid." }, { status: 400 });
    }

    const db = getDb();
    const [tour] = await db
      .select({ id: tours.id, created_by: tours.created_by })
      .from(tours)
      .where(eq(tours.id, tourId))
      .limit(1);

    if (!tour) {
      return NextResponse.json({ error: "Jadwal touring tidak ditemukan." }, { status: 404 });
    }
    if (tour.created_by !== currentUser.id && currentUser.role !== "admin") {
      return NextResponse.json(
        { error: "Hanya Pembuat Acara atau Admin yang berhak mengubah peran peserta." },
        { status: 403 }
      );
    }

    const [updated] = await db
      .update(tourParticipants)
      .set({ role: body.role, updated_at: new Date() })
      .where(
        and(
          eq(tourParticipants.id, participantId),
          eq(tourParticipants.tour_id, tourId)
        )
      )
      .returning();

    if (!updated) {
      return NextResponse.json({ error: "Peserta tidak ditemukan di touring ini." }, { status: 404 });
    }

    return NextResponse.json({ participant: updated });
  } catch (error) {
    console.error("PATCH participant role error:", error);
    return NextResponse.json(
      { error: "Gagal mengubah peran peserta." },
      { status: 500 }
    );
  }
}
