import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { participationPayments, tours } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { loadTourFinance } from "@/lib/tourAccess";
import { parsePositiveInt } from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function DELETE(
  _req: Request,
  { params }: { params: { id: string; contributionId: string } }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Silakan login terlebih dahulu." }, { status: 401 });
    }

    const tourId = parsePositiveInt(params.id);
    const contributionId = parsePositiveInt(params.contributionId);
    if (!tourId || !contributionId) {
      return NextResponse.json({ error: "Parameter tidak valid." }, { status: 400 });
    }

    const db = getDb();
    const [tour] = await db
      .select({ created_by: tours.created_by })
      .from(tours)
      .where(eq(tours.id, tourId))
      .limit(1);

    const [payment] = await db
      .select()
      .from(participationPayments)
      .where(
        and(
          eq(participationPayments.id, contributionId),
          eq(participationPayments.tour_id, tourId)
        )
      )
      .limit(1);

    if (!tour || !payment) {
      return NextResponse.json({ error: "Catatan partisipasi tidak ditemukan." }, { status: 404 });
    }

    const canDelete =
      currentUser.role === "admin" ||
      tour.created_by === currentUser.id ||
      payment.from_user_id === currentUser.id ||
      payment.to_user_id === currentUser.id;

    if (!canDelete) {
      return NextResponse.json(
        { error: "Tidak memiliki izin menghapus catatan ini." },
        { status: 403 }
      );
    }

    await db
      .delete(participationPayments)
      .where(eq(participationPayments.id, contributionId));

    const updated = await loadTourFinance(tourId);
    return NextResponse.json({ ok: true, ...updated });
  } catch (error) {
    console.error("DELETE /api/tours/[id]/contributions/[contributionId] error:", error);
    return NextResponse.json(
      { error: "Gagal menghapus catatan partisipasi." },
      { status: 500 }
    );
  }
}
