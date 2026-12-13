import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { expenses, tourParticipants } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { getTourAccessContext, loadTourFinance } from "@/lib/tourAccess";
import { cleanText, parsePositiveInt } from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function GET(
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

    const access = await getTourAccessContext(tourId, currentUser);
    if (!access.found) {
      return NextResponse.json({ error: "Jadwal touring tidak ditemukan." }, { status: 404 });
    }
    if (!access.allowed) {
      return NextResponse.json(
        { error: "Hanya member yang ikut touring ini yang dapat melihat patungan." },
        { status: 403 }
      );
    }

    const result = await loadTourFinance(tourId);
    return NextResponse.json(result);
  } catch (error) {
    console.error("GET /api/tours/[id]/expenses error:", error);
    return NextResponse.json(
      { error: "Gagal memuat catatan patungan." },
      { status: 500 }
    );
  }
}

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
        { error: "Hanya anggota rombongan terverifikasi yang dapat mencatat pengeluaran." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const title = cleanText(body?.title, 120);
    const amount = parsePositiveInt(body?.amount);
    const paidBy = parsePositiveInt(body?.paid_by) ?? currentUser.id;

    if (!title || title.length < 2) {
      return NextResponse.json(
        { error: "Keterangan pengeluaran minimal 2 karakter." },
        { status: 400 }
      );
    }
    if (!amount || amount > 1_000_000_000) {
      return NextResponse.json(
        { error: "Nominal pengeluaran harus berupa angka positif (IDR)." },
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
    if (!participantIds.has(paidBy)) {
      return NextResponse.json(
        { error: "Pembayar (talangan) harus merupakan peserta terverifikasi rombongan ini." },
        { status: 400 }
      );
    }

    const [created] = await db
      .insert(expenses)
      .values({
        tour_id: tourId,
        title,
        amount,
        paid_by: paidBy,
      })
      .returning();

    const updated = await loadTourFinance(tourId);
    return NextResponse.json({ expense: created, ...updated }, { status: 201 });
  } catch (error) {
    console.error("POST /api/tours/[id]/expenses error:", error);
    return NextResponse.json(
      { error: "Gagal mencatat pengeluaran patungan." },
      { status: 500 }
    );
  }
}
