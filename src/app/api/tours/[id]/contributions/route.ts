import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { participationPayments, tourParticipants } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { getTourAccessContext, loadTourFinance } from "@/lib/tourAccess";
import { cleanText, parsePositiveInt } from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function POST(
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
        { error: "Hanya peserta rombongan terverifikasi yang dapat membayar partisipasi." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const fromUserId = parsePositiveInt(body?.from_user_id) ?? currentUser.id;
    const toUserId = parsePositiveInt(body?.to_user_id) ?? access.tour.created_by;
    const amount = parsePositiveInt(body?.amount);
    const note = cleanText(body?.note ?? "Bayar Partisipasi Patungan", 120) || "Bayar Partisipasi";

    if (!amount || amount > 1_000_000_000) {
      return NextResponse.json(
        { error: "Nominal bayar partisipasi harus berupa angka positif." },
        { status: 400 }
      );
    }
    if (fromUserId === toUserId) {
      return NextResponse.json(
        { error: "Pembayar dan penerima setoran tidak boleh orang yang sama." },
        { status: 400 }
      );
    }

    const db = getDb();
    const participants = await db
      .select({ user_id: tourParticipants.user_id })
      .from(tourParticipants)
      .where(
        and(
          eq(tourParticipants.tour_id, tourId),
          eq(tourParticipants.approval_status, "approved")
        )
      );

    const participantIds = new Set(participants.map((p) => p.user_id));
    if (!participantIds.has(fromUserId) || !participantIds.has(toUserId)) {
      return NextResponse.json(
        { error: "Pengirim dan penerima harus merupakan peserta rombongan ini." },
        { status: 400 }
      );
    }

    const [created] = await db
      .insert(participationPayments)
      .values({
        tour_id: tourId,
        from_user_id: fromUserId,
        to_user_id: toUserId,
        amount,
        note,
      })
      .returning();

    const updated = await loadTourFinance(tourId);
    return NextResponse.json({ contribution: created, ...updated }, { status: 201 });
  } catch (error) {
    console.error("POST /api/tours/[id]/contributions error:", error);
    return NextResponse.json(
      { error: "Gagal mencatat pembayaran partisipasi." },
      { status: 500 }
    );
  }
}
