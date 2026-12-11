"use client";

import React, { useState } from "react";
import {
  ArrowRightLeft,
  Check,
  Copy,
  MessageCircle,
  PlusCircle,
  Receipt,
  Trash2,
  Wallet,
} from "lucide-react";
import { formatDateTimeID, formatRupiah } from "@/lib/constants";
import {
  buildExpenseWhatsAppText,
  type SettlementExpense,
  type SettlementSummary,
} from "@/lib/settlements";
import type { ParticipantItem } from "./ParticipantsTab";
import { useApp } from "./ToastProvider";

interface ExpensesTabProps {
  tourId: number;
  tourTitle: string;
  tourCode: string;
  destination: string;
  tourDate: string;
  isJoined: boolean;
  isCreator: boolean;
  currentUserId: number | null;
  participants: ParticipantItem[];
  expenses: SettlementExpense[];
  settlement: SettlementSummary;
  onUpdated: (
    nextExpenses: SettlementExpense[],
    nextSettlement: SettlementSummary
  ) => void;
}

export function ExpensesTab({
  tourId,
  tourTitle,
  tourCode,
  destination,
  tourDate,
  isJoined,
  isCreator,
  currentUserId,
  participants,
  expenses,
  settlement,
  onUpdated,
}: ExpensesTabProps) {
  const { showToast, confirmAction } = useApp();
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [paidBy, setPaidBy] = useState<string>(
    currentUserId ? String(currentUserId) : ""
  );
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  const handleAddExpense = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!isJoined || submitting) return;

    const parsedAmount = Number(amount.replace(/[^0-9]/g, ""));
    if (!title.trim() || !parsedAmount || parsedAmount <= 0) {
      showToast("Isi keterangan dan nominal pengeluaran yang valid.", "warning");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/tours/${tourId}/expenses`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          amount: parsedAmount,
          paid_by: paidBy ? Number(paidBy) : currentUserId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error ?? "Gagal mencatat pengeluaran.", "error");
        return;
      }

      onUpdated(data.expenses, data.settlement);
      setTitle("");
      setAmount("");
      showToast("Pengeluaran berhasil dicatat & patungan dihitung ulang.", "success");
    } catch {
      showToast("Koneksi gagal saat menyimpan pengeluaran.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteExpense = async (expense: SettlementExpense) => {
    if (deletingId !== null) return;
    const ok = await confirmAction({
      title: "Hapus Catatan Pengeluaran?",
      description: `Hapus "${expense.title}" (${formatRupiah(
        expense.amount
      )})? Pembagian patungan akan otomatis dihitung ulang.`,
      confirmLabel: "Hapus",
      danger: true,
    });
    if (!ok) return;

    setDeletingId(expense.id);
    try {
      const res = await fetch(`/api/tours/${tourId}/expenses/${expense.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error ?? "Gagal menghapus pengeluaran.", "error");
        return;
      }

      const refreshRes = await fetch(`/api/tours/${tourId}/expenses`, {
        cache: "no-store",
      });
      if (refreshRes.ok) {
        const refreshed = await refreshRes.json();
        onUpdated(refreshed.expenses, refreshed.settlement);
      }
      showToast("Catatan pengeluaran dihapus.", "info");
    } catch {
      showToast("Koneksi gagal saat menghapus pengeluaran.", "error");
    } finally {
      setDeletingId(null);
    }
  };

  const handleShareWhatsApp = () => {
    const text = buildExpenseWhatsAppText(
      {
        title: tourTitle,
        tour_code: tourCode,
        destination,
        date: tourDate,
      },
      settlement,
      expenses
    );
    window.open(
      `https://wa.me/?text=${encodeURIComponent(text)}`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  const handleCopySummary = async () => {
    const text = buildExpenseWhatsAppText(
      {
        title: tourTitle,
        tour_code: tourCode,
        destination,
        date: tourDate,
      },
      settlement,
      expenses
    );
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      showToast("Rekap patungan disalin ke clipboard.", "success");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast("Gagal menyalin teks ke clipboard.", "error");
    }
  };

  return (
    <div className="space-y-5">
      {/* Grid 3 Kolom Metrik Patungan */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
        <div className="rounded-2xl border border-zinc-800 bg-obsidian-900 p-3.5 sm:p-4">
          <p className="text-[11px] font-medium text-zinc-400 sm:text-xs">
            Total Biaya
          </p>
          <p className="mt-1 text-sm font-extrabold text-white sm:text-xl">
            {formatRupiah(settlement.total_amount)}
          </p>
        </div>

        <div className="rounded-2xl border border-orange-500/30 bg-obsidian-900 p-3.5 sm:p-4">
          <p className="text-[11px] font-medium text-orange-300 sm:text-xs">
            Rata / Rider
          </p>
          <p className="mt-1 text-sm font-extrabold text-orange-400 sm:text-xl">
            {formatRupiah(settlement.per_person_share)}
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-obsidian-900 p-3.5 sm:p-4">
          <p className="text-[11px] font-medium text-zinc-400 sm:text-xs">
            Jumlah Nota
          </p>
          <p className="mt-1 text-sm font-extrabold text-zinc-100 sm:text-xl">
            {expenses.length} item
          </p>
        </div>
      </div>

      {/* Tombol Aksi Bagikan Rekap ke WhatsApp */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-800/80 bg-obsidian-900/70 p-3.5">
        <div className="flex items-center gap-2 text-xs text-zinc-300">
          <Wallet className="h-4 w-4 text-emerald-400" />
          <span>
            Dibagi rata otomatis untuk{" "}
            <strong>{settlement.participant_count} rider</strong> dalam
            rombongan.
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopySummary}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-obsidian-800 px-3 py-2 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-700"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            Salin Rekap
          </button>
          <button
            type="button"
            onClick={handleShareWhatsApp}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-emerald-500"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            Kirim ke WhatsApp
          </button>
        </div>
      </div>

      {/* Form Tambah Pengeluaran */}
      {isJoined ? (
        <form
          onSubmit={handleAddExpense}
          className="rounded-2xl border border-zinc-800 bg-obsidian-900 p-4"
        >
          <h3 className="flex items-center gap-2 text-sm font-bold text-white">
            <PlusCircle className="h-4 w-4 text-orange-400" />
            Catat Pengeluaran Baru
          </h3>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="sm:col-span-5">
              <label className="mb-1 block text-[11px] font-semibold text-zinc-400">
                Keperluan / Nota
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Contoh: Kopi & Gorengan Rest Area"
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="mb-1 block text-[11px] font-semibold text-zinc-400">
                Nominal (Rp)
              </label>
              <input
                type="number"
                required
                min={100}
                step={100}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="150000"
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-semibold text-zinc-400">
                Ditalangi Oleh
              </label>
              <select
                value={paidBy || (currentUserId ? String(currentUserId) : "")}
                onChange={(e) => setPaidBy(e.target.value)}
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-2.5 py-2 text-sm text-white focus:border-orange-500 focus:outline-none"
              >
                {participants.map((p) => (
                  <option key={p.user_id} value={p.user_id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end sm:col-span-2">
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-gradient-to-r from-orange-500 to-red-600 px-3 py-2 text-sm font-bold text-white transition hover:brightness-110 disabled:opacity-50"
              >
                {submitting ? "Simpan..." : "Tambah"}
              </button>
            </div>
          </div>
        </form>
      ) : (
        <div className="rounded-2xl border border-zinc-800 bg-obsidian-900 p-4 text-xs text-zinc-400">
          Gabung ke dalam rombongan terlebih dahulu untuk mencatat pengeluaran patungan.
        </div>
      )}

      {/* Dua Kolom: Log Nota & Rekomendasi Transfer Pelunasan */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Tabel Fluid Log Pengeluaran */}
        <div className="rounded-2xl border border-zinc-800 bg-obsidian-900 p-4 lg:col-span-7">
          <h3 className="flex items-center gap-2 text-sm font-bold text-white">
            <Receipt className="h-4 w-4 text-orange-400" />
            Log Pengeluaran Perjalanan
          </h3>

          {expenses.length === 0 ? (
            <p className="mt-4 text-xs text-zinc-400">
              Belum ada pengeluaran yang dicatat pada touring ini.
            </p>
          ) : (
            <div className="mt-3 overflow-hidden rounded-xl border border-zinc-800/80">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-zinc-800 bg-obsidian-950 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 sm:text-xs">
                    <th className="px-3 py-2.5">Keterangan</th>
                    <th className="px-3 py-2.5">Talangan</th>
                    <th className="px-3 py-2.5 text-right">Nominal</th>
                    <th className="px-2 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70 text-[11px] sm:text-sm">
                  {expenses.map((exp) => {
                    const canDelete =
                      currentUserId === exp.paid_by || isCreator;
                    return (
                      <tr
                        key={exp.id}
                        className="transition hover:bg-obsidian-850/60"
                      >
                        <td className="px-3 py-2.5 align-top">
                          <div className="font-semibold text-zinc-100">
                            {exp.title}
                          </div>
                          <div className="text-[10px] text-zinc-500 sm:text-xs">
                            {formatDateTimeID(exp.created_at)}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 align-top text-zinc-300">
                          {exp.payer_name}
                        </td>
                        <td className="px-3 py-2.5 text-right align-top font-mono font-semibold text-orange-300">
                          {formatRupiah(exp.amount)}
                        </td>
                        <td className="px-2 py-2.5 text-right align-top">
                          {canDelete ? (
                            <button
                              type="button"
                              disabled={deletingId === exp.id}
                              onClick={() => handleDeleteExpense(exp)}
                              aria-label="Hapus pengeluaran"
                              className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-red-500/15 hover:text-red-400 disabled:opacity-40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ) : (
                            <span className="text-[10px] text-zinc-600">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Ringkasan Pelunasan & Saldo Rider */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-zinc-800 bg-obsidian-900 p-4">
            <h3 className="flex items-center gap-2 text-sm font-bold text-white">
              <ArrowRightLeft className="h-4 w-4 text-emerald-400" />
              Siapa Bayar Siapa
            </h3>

            {settlement.transfers.length === 0 ? (
              <p className="mt-3 text-xs text-zinc-400">
                {settlement.total_amount === 0
                  ? "Belum ada perhitungan transfer karena total biaya masih Rp0."
                  : "Semua peserta sudah impas."}
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {settlement.transfers.map((tr, idx) => (
                  <div
                    key={`${tr.from_user_id}-${tr.to_user_id}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-obsidian-950 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-red-300">
                        {tr.from_name}
                      </span>
                      <span className="mx-1.5 text-zinc-500">&rarr;</span>
                      <span className="font-bold text-emerald-300">
                        {tr.to_name}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono font-bold text-white">
                      {formatRupiah(tr.amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-obsidian-900 p-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
              Posisi Saldo Per Rider
            </h4>
            <div className="mt-3 space-y-2">
              {settlement.balances.map((b) => (
                <div
                  key={b.user_id}
                  className="flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-semibold text-zinc-200">{b.name}</p>
                    <p className="text-[11px] text-zinc-500">
                      Talang: {formatRupiah(b.paid)}
                    </p>
                  </div>
                  <span
                    className={`font-mono font-bold ${
                      b.net > 1
                        ? "text-emerald-400"
                        : b.net < -1
                        ? "text-red-400"
                        : "text-zinc-400"
                    }`}
                  >
                    {b.net > 0 ? `+${formatRupiah(b.net)}` : formatRupiah(b.net)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
