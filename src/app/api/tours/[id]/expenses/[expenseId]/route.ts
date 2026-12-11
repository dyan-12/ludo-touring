import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { expenses, tours } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { parsePositiveInt } from "@/lib/validators";

export const dynamic = "force-dynamic";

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
      return NextResponse.json({ error: "Catatan pengeluaran tidak ditemukan." }, { status: 404 });
    }

    if (expense.paid_by !== currentUser.id && tour.created_by !== currentUser.id) {
      return NextResponse.json(
        { error: "Hanya pembayar atau Pembuat Acara yang dapat menghapus pengeluaran ini." },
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
