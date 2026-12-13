import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { tours } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import {
  getTourAccessContext,
  loadTourFinance,
  loadTourParticipantsDetailed,
} from "@/lib/tourAccess";
import { isValidTourStatus, parsePositiveInt } from "@/lib/validators";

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
    if (!isValidTourStatus(body?.status)) {
      return NextResponse.json({ error: "Status touring tidak valid." }, { status: 400 });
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
        { error: "Hanya Pembuat Acara atau Admin yang berhak mengubah status touring." },
        { status: 403 }
      );
    }

    const [updated] = await db
      .update(tours)
      .set({ status: body.status })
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
