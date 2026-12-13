import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { expenses, tourParticipants, tours } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { loadTourFinance } from "@/lib/tourAccess";
import { cleanText, parsePositiveInt } from "@/lib/validators";

export const dynamic = "force-dynamic";

async function canModifyExpense(params: {
  tourId: number;
  userId: number;
  userRole: string;
  expensePaidBy: number;
  tourCreatorId: number;
}) {
  if (
    params.userRole === "admin" ||
    params.tourCreatorId === params.userId ||
    params.expensePaidBy === params.userId
  ) {
    return true;
  }
  const db = getDb();
  const [participant] = await db
    .select({ role: tourParticipants.role })
    .from(tourParticipants)
    .where(
      and(
        eq(tourParticipants.tour_id, params.tourId),
        eq(tourParticipants.user_id, params.userId),
        eq(tourParticipants.approval_status, "approved")
      )
    )
    .limit(1);
  return participant?.role === "Bendahara";
}

export async function PATCH(
  req: Request,
  { params }: { params: { id: string; expenseId: string } }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Silakan login terlebih dahulu." }, { status: 401 });
    }

    const tourId = parsePositiveInt(params.id);
    const expenseId = parsePositiveInt(params.expenseId);
    if (!tourId || !expenseId) {
      return NextResponse.json({ error: "Parameter tidak valid." }, { status: 400 });
    }

    const db = getDb();
    const [tour] = await db
      .select({ created_by: tours.created_by })
      .from(tours)
      .where(eq(tours.id, tourId))
      .limit(1);

    const [expense] = await db
      .select()
      .from(expenses)
      .where(and(eq(expenses.id, expenseId), eq(expenses.tour_id, tourId)))
      .limit(1);

    if (!tour || !expense) {
      return NextResponse.json(
        { error: "Catatan pengeluaran tidak ditemukan." },
        { status: 404 }
      );
    }

    const allowed = await canModifyExpense({
      tourId,
      userId: currentUser.id,
      userRole: currentUser.role,
      expensePaidBy: expense.paid_by,
      tourCreatorId: tour.created_by,
    });
    if (!allowed) {
      return NextResponse.json(
        { error: "Anda tidak memiliki izin mengubah pengeluaran ini." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const title = cleanText(body?.title, 120);
    const amount = parsePositiveInt(body?.amount);
    const paidBy = parsePositiveInt(body?.paid_by) ?? expense.paid_by;

    if (!title || !amount || amount > 1_000_000_000) {
      return NextResponse.json(
        { error: "Keterangan dan nominal pengeluaran harus valid." },
        { status: 400 }
      );
    }

    await db
      .update(expenses)
      .set({ title, amount, paid_by: paidBy })
      .where(and(eq(expenses.id, expenseId), eq(expenses.tour_id, tourId)));

    const finance = await loadTourFinance(tourId);
    return NextResponse.json({ finance });
  } catch (error) {
    console.error("PATCH /api/tours/[id]/expenses/[expenseId] error:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui catatan pengeluaran." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: { id: string; expenseId: string } }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Silakan login terlebih dahulu." }, { status: 401 });
    }

    const tourId = parsePositiveInt(params.id);
    const expenseId = parsePositiveInt(params.expenseId);
    if (!tourId || !expenseId) {
      return NextResponse.json({ error: "Parameter tidak valid." }, { status: 400 });
    }

    const db = getDb();
    const [tour] = await db
      .select({ created_by: tours.created_by })
      .from(tours)
      .where(eq(tours.id, tourId))
      .limit(1);

    const [expense] = await db
      .select()
      .from(expenses)
      .where(and(eq(expenses.id, expenseId), eq(expenses.tour_id, tourId)))
      .limit(1);

    if (!tour || !expense) {
      return NextResponse.json(
        { error: "Catatan pengeluaran tidak ditemukan." },
        { status: 404 }
      );
    }

    const allowed = await canModifyExpense({
      tourId,
      userId: currentUser.id,
      userRole: currentUser.role,
      expensePaidBy: expense.paid_by,
      tourCreatorId: tour.created_by,
    });
    if (!allowed) {
      return NextResponse.json(
        { error: "Anda tidak memiliki izin menghapus pengeluaran ini." },
        { status: 403 }
      );
    }

    await db.delete(expenses).where(eq(expenses.id, expenseId));
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/tours/[id]/expenses/[expenseId] error:", error);
    return NextResponse.json(
      { error: "Gagal menghapus catatan pengeluaran." },
      { status: 500 }
    );
  }
}
