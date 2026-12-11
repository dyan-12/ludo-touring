import { asc, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { expenses, tourParticipants, users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { calculateSettlement } from "@/lib/settlements";
import { cleanText, parsePositiveInt } from "@/lib/validators";

export const dynamic = "force-dynamic";

async function loadExpensesAndSettlement(tourId: number) {
  const db = getDb();
  const participantRows = await db
    .select({
      user_id: tourParticipants.user_id,
      name: users.name,
      motor_type: users.motor_type,
    })
    .from(tourParticipants)
    .innerJoin(users, eq(tourParticipants.user_id, users.id))
    .where(eq(tourParticipants.tour_id, tourId))
    .orderBy(asc(tourParticipants.id));

  const expenseRows = await db
    .select({
      id: expenses.id,
      tour_id: expenses.tour_id,
      title: expenses.title,
      amount: expenses.amount,
      paid_by: expenses.paid_by,
      created_at: expenses.created_at,
      payer_name: users.name,
    })
    .from(expenses)
    .innerJoin(users, eq(expenses.paid_by, users.id))
    .where(eq(expenses.tour_id, tourId))
    .orderBy(desc(expenses.created_at), desc(expenses.id));

  const settlement = calculateSettlement(participantRows, expenseRows);
  return { expenses: expenseRows, settlement };
}

export async function GET(
  _req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const tourId = parsePositiveInt(params.id);
    if (!tourId) {
      return NextResponse.json({ error: "ID touring tidak valid." }, { status: 400 });
    }

    const result = await loadExpensesAndSettlement(tourId);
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
      .where(eq(tourParticipants.tour_id, tourId));

    const participantIds = new Set(participants.map((p) => p.user_id));
    if (!participantIds.has(currentUser.id)) {
      return NextResponse.json(
        { error: "Hanya anggota rombongan yang dapat mencatat biaya patungan." },
        { status: 403 }
      );
    }
    if (!participantIds.has(paidBy)) {
      return NextResponse.json(
        { error: "Pembayar (talangan) harus merupakan peserta rombongan ini." },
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

    const updated = await loadExpensesAndSettlement(tourId);
    return NextResponse.json({ expense: created, ...updated }, { status: 201 });
  } catch (error) {
    console.error("POST /api/tours/[id]/expenses error:", error);
    return NextResponse.json(
      { error: "Gagal mencatat pengeluaran patungan." },
      { status: 500 }
    );
  }
}
