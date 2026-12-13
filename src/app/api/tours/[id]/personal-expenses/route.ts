import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { personalExpenses, tourParticipants } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { getTourAccessContext, loadTourFinance } from "@/lib/tourAccess";

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Silakan login terlebih dahulu." }, { status: 401 });
    }

    const tourId = Number(params.id);
    if (!Number.isInteger(tourId) || tourId <= 0) {
      return NextResponse.json({ error: "ID touring tidak valid." }, { status: 400 });
    }

    const access = await getTourAccessContext(tourId, user);
    if (!access.found) {
      return NextResponse.json({ error: "Touring tidak ditemukan." }, { status: 404 });
    }

    const canManage =
      user.role === "admin" || access.myParticipant?.role === "Bendahara";
    if (!canManage) {
      return NextResponse.json(
        { error: "Hanya Admin atau Bendahara yang dapat mencatat pengeluaran pribadi." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const targetUserId = Number(body.user_id);
    const title = String(body.title ?? "").trim();
    const amount = Number(body.amount);

    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      return NextResponse.json({ error: "Member harus dipilih." }, { status: 400 });
    }
    if (!title || title.length > 120) {
      return NextResponse.json(
        { error: "Keterangan pengeluaran pribadi wajib diisi (maks 120 karakter)." },
        { status: 400 }
      );
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json(
        { error: "Nominal harus lebih besar dari 0." },
        { status: 400 }
      );
    }

    const db = getDb();
    const [memberRow] = await db
      .select({ id: tourParticipants.id })
      .from(tourParticipants)
      .where(
        and(
          eq(tourParticipants.tour_id, tourId),
          eq(tourParticipants.user_id, targetUserId),
          eq(tourParticipants.approval_status, "approved")
        )
      )
      .limit(1);

    if (!memberRow) {
      return NextResponse.json(
        { error: "Member belum terdaftar/disetujui di rombongan touring ini." },
        { status: 400 }
      );
    }

    await db.insert(personalExpenses).values({
      tour_id: tourId,
      user_id: targetUserId,
      title,
      amount: Math.round(amount),
      created_by: user.id,
    });

    const finance = await loadTourFinance(tourId);
    return NextResponse.json({ finance }, { status: 201 });
  } catch (err) {
    console.error("POST /api/tours/[id]/personal-expenses error:", err);
    return NextResponse.json(
      { error: "Gagal menyimpan pengeluaran pribadi." },
      { status: 500 }
    );
  }
}
