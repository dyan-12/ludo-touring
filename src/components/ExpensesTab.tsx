"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowRightLeft,
  Banknote,
  Check,
  Copy,
  MessageCircle,
  Pencil,
  PlusCircle,
  Receipt,
  Trash2,
  User,
  UserCheck,
  Wallet,
  X,
} from "lucide-react";
import { formatDateTimeID, formatRupiah } from "@/lib/constants";
import {
  buildExpenseWhatsAppText,
  buildMemberWhatsAppText,
  buildPersonalExpenseWhatsAppText,
  type ParticipationPaymentItem,
  type PersonalExpenseItem,
  type SettlementExpense,
  type SettlementSummary,
} from "@/lib/settlements";
import { normalizeWhatsAppTarget } from "@/lib/validators";
import type { ParticipantItem } from "./ParticipantsTab";
import { useApp } from "./ToastProvider";

interface ExpensesTabProps {
  tourId: number;
  tourTitle: string;
  tourCode: string;
  destination: string;
  tourDate: string;
  tourCreatorId: number;
  isJoined: boolean;
  isCreator: boolean;
  canManagePersonal?: boolean;
  currentUserId: number | null;
  participants: ParticipantItem[];
  expenses: SettlementExpense[];
  contributions: ParticipationPaymentItem[];
  personalExpenses?: PersonalExpenseItem[];
  settlement: SettlementSummary;
  onUpdated: (
    nextExpenses: SettlementExpense[],
    nextContributions: ParticipationPaymentItem[],
    nextSettlement: SettlementSummary,
    nextPersonalExpenses?: PersonalExpenseItem[]
  ) => void;
}

export function ExpensesTab({
  tourId,
  tourTitle,
  tourCode,
  destination,
  tourDate,
  tourCreatorId,
  isJoined,
  isCreator,
  canManagePersonal = false,
  currentUserId,
  participants,
  expenses,
  contributions,
  personalExpenses = [],
  settlement,
  onUpdated,
}: ExpensesTabProps) {
  const { showToast, confirmAction } = useApp();
  const [formMode, setFormMode] = useState<
    "expense" | "participation" | "personal"
  >("expense");

  // State Catat Pengeluaran Baru
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [paidBy, setPaidBy] = useState<string>(
    currentUserId ? String(currentUserId) : ""
  );

  // State Bayar Partisipasi
  const [fromUserId, setFromUserId] = useState<string>(
    currentUserId ? String(currentUserId) : ""
  );
  const [toUserId, setToUserId] = useState<string>(() => {
    const fallbackReceiver =
      participants.find((p) => p.user_id === tourCreatorId)?.user_id ??
      participants[0]?.user_id;
    return fallbackReceiver ? String(fallbackReceiver) : "";
  });
  const [contribAmount, setContribAmount] = useState("");
  const [contribNote, setContribNote] = useState("");

  // State Pengeluaran Pribadi (per member)
  const [personalUserId, setPersonalUserId] = useState<string>(
    participants[0]?.user_id
      ? String(participants[0].user_id)
      : currentUserId
      ? String(currentUserId)
      : ""
  );
  const [personalTitle, setPersonalTitle] = useState("");
  const [personalAmount, setPersonalAmount] = useState("");
  const [editingPersonalId, setEditingPersonalId] = useState<number | null>(
    null
  );
  const [editPersonalTitle, setEditPersonalTitle] = useState("");
  const [editPersonalAmount, setEditPersonalAmount] = useState("");
  const [editPersonalUserId, setEditPersonalUserId] = useState<string>("");

  // State Edit / Tambah Cepat Pengeluaran di Kartu Member
  const [editingExpenseId, setEditingExpenseId] = useState<number | null>(null);
  const [editExpenseTitle, setEditExpenseTitle] = useState("");
  const [editExpenseAmount, setEditExpenseAmount] = useState("");
  const [editExpensePaidBy, setEditExpensePaidBy] = useState("");
  const [quickMemberUserId, setQuickMemberUserId] = useState<number | null>(
    null
  );
  const [quickTitle, setQuickTitle] = useState("");
  const [quickAmount, setQuickAmount] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const participantMap = useMemo(() => {
    const map = new Map<number, ParticipantItem>();
    for (const p of participants) map.set(p.user_id, p);
    return map;
  }, [participants]);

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

      onUpdated(data.expenses, data.contributions ?? contributions, data.settlement);
      setTitle("");
      setAmount("");
      showToast("Pengeluaran berhasil dicatat & patungan dihitung ulang.", "success");
    } catch {
      showToast("Koneksi gagal saat menyimpan pengeluaran.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddContribution = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!isJoined || submitting) return;

    const parsedAmount = Number(contribAmount.replace(/[^0-9]/g, ""));
    const senderId = Number(fromUserId || currentUserId);
    const receiverId = Number(toUserId || tourCreatorId);

    if (!parsedAmount || parsedAmount <= 0) {
      showToast("Isi nominal bayar partisipasi yang valid.", "warning");
      return;
    }
    if (!senderId || !receiverId || senderId === receiverId) {
      showToast("Pembayar dan penerima setoran tidak boleh sama.", "warning");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/tours/${tourId}/contributions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          from_user_id: senderId,
          to_user_id: receiverId,
          amount: parsedAmount,
          note: contribNote.trim() || "Bayar Partisipasi",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error ?? "Gagal mencatat bayar partisipasi.", "error");
        return;
      }

      onUpdated(data.expenses, data.contributions, data.settlement);
      setContribAmount("");
      setContribNote("");
      showToast("Pembayaran partisipasi berhasil dicatat!", "success");
    } catch {
      showToast("Koneksi gagal saat menyimpan pembayaran partisipasi.", "error");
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

    setDeletingId(`exp-${expense.id}`);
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
        onUpdated(
          refreshed.expenses,
          refreshed.contributions ?? [],
          refreshed.settlement
        );
      }
      showToast("Catatan pengeluaran dihapus.", "info");
    } catch {
      showToast("Koneksi gagal saat menghapus pengeluaran.", "error");
    } finally {
      setDeletingId(null);
    }
  };

  const handleDeleteContribution = async (item: ParticipationPaymentItem) => {
    if (deletingId !== null) return;
    const ok = await confirmAction({
      title: "Hapus Catatan Bayar Partisipasi?",
      description: `Hapus setoran ${item.from_name} ke ${item.to_name} (${formatRupiah(
        item.amount
      )})?`,
      confirmLabel: "Hapus",
      danger: true,
    });
    if (!ok) return;

    setDeletingId(`con-${item.id}`);
    try {
      const res = await fetch(
        `/api/tours/${tourId}/contributions/${item.id}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error ?? "Gagal menghapus catatan partisipasi.", "error");
        return;
      }
      onUpdated(data.expenses, data.contributions, data.settlement);
      showToast("Catatan bayar partisipasi dihapus.", "info");
    } catch {
      showToast("Koneksi gagal saat menghapus catatan.", "error");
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
      expenses,
      contributions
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
      expenses,
      contributions
    );
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey("summary");
      showToast("Rekap patungan disalin ke clipboard.", "success");
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      showToast("Gagal menyalin teks ke clipboard.", "error");
    }
  };

  const handleShareToMember = (memberUserId: number, viaCopy = false) => {
    const balance = settlement.balances.find((b) => b.user_id === memberUserId);
    if (!balance) return;
    const memberExpenses = expenses.filter((e) => e.paid_by === memberUserId);
    const memberPayments = contributions.filter(
      (c) => c.from_user_id === memberUserId
    );

    const text = buildMemberWhatsAppText({
      tour: {
        title: tourTitle,
        tour_code: tourCode,
        destination,
        date: tourDate,
      },
      member: balance,
      summary: settlement,
      memberExpenses,
      memberPayments,
    });

    if (viaCopy) {
      navigator.clipboard
        .writeText(text)
        .then(() => {
          setCopiedKey(`member-${memberUserId}`);
          showToast(`Rincian untuk ${balance.name} disalin!`, "success");
          setTimeout(() => setCopiedKey(null), 2000);
        })
        .catch(() => showToast("Gagal menyalin teks.", "error"));
      return;
    }

    const phoneRaw = participantMap.get(memberUserId)?.phone ?? balance.phone ?? "";
    const waTarget = normalizeWhatsAppTarget(phoneRaw);
    const url = waTarget
      ? `https://wa.me/${waTarget}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const handleAddPersonalExpense = async (
    e: React.FormEvent<HTMLFormElement>
  ) => {
    e.preventDefault();
    if (!canManagePersonal || submitting) return;

    const targetUserId = Number(personalUserId || participants[0]?.user_id);
    const parsedAmount = Number(personalAmount.replace(/[^0-9]/g, ""));
    if (!targetUserId || !personalTitle.trim() || !parsedAmount || parsedAmount <= 0) {
      showToast(
        "Pilih member, isi keperluan pribadi, dan nominal yang valid.",
        "warning"
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/tours/${tourId}/personal-expenses`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: targetUserId,
          title: personalTitle.trim(),
          amount: parsedAmount,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error ?? "Gagal mencatat pengeluaran pribadi.", "error");
        return;
      }

      onUpdated(
        data.finance.expenses,
        data.finance.contributions,
        data.finance.settlement,
        data.finance.personal_expenses
      );
      setPersonalTitle("");
      setPersonalAmount("");
      showToast("Pengeluaran pribadi member berhasil dicatat!", "success");
    } catch {
      showToast("Koneksi gagal saat menyimpan pengeluaran pribadi.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEditPersonal = async (itemId: number) => {
    if (!canManagePersonal || submitting) return;
    const parsedAmount = Number(editPersonalAmount.replace(/[^0-9]/g, ""));
    if (!editPersonalTitle.trim() || !parsedAmount || parsedAmount <= 0) {
      showToast("Isi keterangan & nominal pengeluaran pribadi yang valid.", "warning");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(
        `/api/tours/${tourId}/personal-expenses/${itemId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            user_id: Number(editPersonalUserId),
            title: editPersonalTitle.trim(),
            amount: parsedAmount,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error ?? "Gagal memperbarui pengeluaran pribadi.", "error");
        return;
      }
      onUpdated(
        data.finance.expenses,
        data.finance.contributions,
        data.finance.settlement,
        data.finance.personal_expenses
      );
      setEditingPersonalId(null);
      showToast("Pengeluaran pribadi berhasil diperbarui.", "success");
    } catch {
      showToast("Koneksi gagal saat mengedit pengeluaran pribadi.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEditExpense = async (expenseId: number) => {
    if (submitting) return;
    const parsedAmount = Number(editExpenseAmount.replace(/[^0-9]/g, ""));
    if (!editExpenseTitle.trim() || !parsedAmount || parsedAmount <= 0) {
      showToast("Isi keterangan dan nominal yang valid.", "warning");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/tours/${tourId}/expenses/${expenseId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: editExpenseTitle.trim(),
          amount: parsedAmount,
          paid_by: editExpensePaidBy ? Number(editExpensePaidBy) : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error ?? "Gagal memperbarui pengeluaran.", "error");
        return;
      }
      onUpdated(
        data.finance.expenses,
        data.finance.contributions,
        data.finance.settlement,
        data.finance.personal_expenses
      );
      setEditingExpenseId(null);
      showToast("Catatan pengeluaran diperbarui.", "success");
    } catch {
      showToast("Koneksi gagal saat menyimpan perubahan.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickAddForMember = async (memberUserId: number) => {
    if (!isJoined || submitting) return;
    const parsedAmount = Number(quickAmount.replace(/[^0-9]/g, ""));
    if (!quickTitle.trim() || !parsedAmount || parsedAmount <= 0) {
      showToast("Isi keterangan dan nominal yang valid.", "warning");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/tours/${tourId}/expenses`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: quickTitle.trim(),
          amount: parsedAmount,
          paid_by: memberUserId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error ?? "Gagal menyimpan catatan member.", "error");
        return;
      }
      onUpdated(data.expenses, data.contributions ?? contributions, data.settlement);
      setQuickMemberUserId(null);
      setQuickTitle("");
      setQuickAmount("");
      showToast("Catatan pengeluaran member berhasil disimpan.", "success");
    } catch {
      showToast("Koneksi gagal saat menyimpan catatan.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteMemberRecords = async (
    memberUserId: number,
    memberName: string
  ) => {
    const mExpenses = expenses.filter((e) => e.paid_by === memberUserId);
    const mPayments = contributions.filter(
      (c) => c.from_user_id === memberUserId
    );
    if (mExpenses.length === 0 && mPayments.length === 0) {
      showToast(`Belum ada catatan pengeluaran milik ${memberName}.`, "info");
      return;
    }

    const ok = await confirmAction({
      title: `Hapus Catatan ${memberName}?`,
      description: `Hapus ${mExpenses.length} pengeluaran dan ${mPayments.length} bayar partisipasi milik ${memberName}?`,
      confirmLabel: "Hapus Semua",
      danger: true,
    });
    if (!ok) return;

    setDeletingId(`member-${memberUserId}`);
    try {
      for (const exp of mExpenses) {
        await fetch(`/api/tours/${tourId}/expenses/${exp.id}`, {
          method: "DELETE",
        });
      }
      for (const pay of mPayments) {
        await fetch(`/api/tours/${tourId}/contributions/${pay.id}`, {
          method: "DELETE",
        });
      }
      const refreshRes = await fetch(`/api/tours/${tourId}/expenses`, {
        cache: "no-store",
      });
      if (refreshRes.ok) {
        const refreshed = await refreshRes.json();
        onUpdated(
          refreshed.expenses,
          refreshed.contributions ?? [],
          refreshed.settlement
        );
      }
      showToast(`Catatan milik ${memberName} berhasil dihapus.`, "info");
    } catch {
      showToast("Koneksi gagal saat menghapus catatan.", "error");
    } finally {
      setDeletingId(null);
    }
  };

  const handleDeletePersonal = async (item: PersonalExpenseItem) => {
    if (!canManagePersonal || deletingId !== null) return;
    const ok = await confirmAction({
      title: "Hapus Pengeluaran Pribadi?",
      description: `Hapus catatan pribadi "${item.title}" milik ${item.member_name} (${formatRupiah(
        item.amount
      )})?`,
      confirmLabel: "Hapus",
      danger: true,
    });
    if (!ok) return;

    setDeletingId(`per-${item.id}`);
    try {
      const res = await fetch(
        `/api/tours/${tourId}/personal-expenses/${item.id}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error ?? "Gagal menghapus pengeluaran pribadi.", "error");
        return;
      }
      onUpdated(
        data.finance.expenses,
        data.finance.contributions,
        data.finance.settlement,
        data.finance.personal_expenses
      );
      showToast("Catatan pengeluaran pribadi dihapus.", "info");
    } catch {
      showToast("Koneksi gagal saat menghapus pengeluaran pribadi.", "error");
    } finally {
      setDeletingId(null);
    }
  };

  const handleSharePersonalMember = (memberUserId: number, viaCopy = false) => {
    const items = personalExpenses.filter((p) => p.user_id === memberUserId);
    if (items.length === 0) return;
    const first = items[0];
    const text = buildPersonalExpenseWhatsAppText({
      tour: {
        title: tourTitle,
        tour_code: tourCode,
        destination,
        date: tourDate,
      },
      memberName: first.member_name,
      memberMotor: first.member_motor,
      items,
    });

    if (viaCopy) {
      navigator.clipboard
        .writeText(text)
        .then(() => {
          setCopiedKey(`personal-${memberUserId}`);
          showToast(
            `Catatan pribadi ${first.member_name} disalin!`,
            "success"
          );
          setTimeout(() => setCopiedKey(null), 2000);
        })
        .catch(() => showToast("Gagal menyalin catatan.", "error"));
      return;
    }

    const waTarget = normalizeWhatsAppTarget(first.member_phone);
    const url = waTarget
      ? `https://wa.me/${waTarget}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const personalGroups = useMemo(() => {
    const grouped = new Map<
      number,
      {
        user_id: number;
        member_name: string;
        member_motor: string;
        member_phone: string;
        total: number;
        items: PersonalExpenseItem[];
      }
    >();

    for (const item of personalExpenses) {
      const existing = grouped.get(item.user_id);
      if (existing) {
        existing.total += item.amount;
        existing.items.push(item);
      } else {
        grouped.set(item.user_id, {
          user_id: item.user_id,
          member_name: item.member_name,
          member_motor: item.member_motor,
          member_phone: item.member_phone,
          total: item.amount,
          items: [item],
        });
      }
    }

    return Array.from(grouped.values());
  }, [personalExpenses]);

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
            Partisipasi Masuk
          </p>
          <p className="mt-1 text-sm font-extrabold text-emerald-400 sm:text-xl">
            {formatRupiah(settlement.total_contributions)}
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
            {copiedKey === "summary" ? (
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
            Kirim ke Grup WA
          </button>
        </div>
      </div>

      {/* Form Catat Pengeluaran Baru + Tombol Bayar Partisipasi + Pengeluaran Pribadi */}
      {isJoined ? (
        <div className="rounded-2xl border border-zinc-800 bg-obsidian-900 p-4">
          <div className="grid grid-cols-3 gap-1.5 border-b border-zinc-800 pb-3 sm:flex sm:flex-wrap sm:items-center sm:gap-2">
            <button
              type="button"
              onClick={() => setFormMode("expense")}
              className={`flex items-center justify-center gap-1 rounded-lg px-1.5 py-2 text-[10.5px] font-bold leading-tight transition sm:inline-flex sm:gap-1.5 sm:rounded-xl sm:px-3.5 sm:text-xs ${
                formMode === "expense"
                  ? "bg-gradient-to-r from-orange-500 to-red-600 text-white shadow-glow"
                  : "border border-zinc-700 bg-obsidian-950 text-zinc-300 hover:bg-obsidian-800"
              }`}
            >
              <PlusCircle className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
              <span className="truncate sm:hidden">Pengeluaran</span>
              <span className="hidden sm:inline">Catat Pengeluaran Baru</span>
            </button>

            <button
              type="button"
              onClick={() => setFormMode("participation")}
              className={`flex items-center justify-center gap-1 rounded-lg px-1.5 py-2 text-[10.5px] font-bold leading-tight transition sm:inline-flex sm:gap-1.5 sm:rounded-xl sm:px-3.5 sm:text-xs ${
                formMode === "participation"
                  ? "bg-emerald-600 text-white shadow-lg"
                  : "border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
              }`}
            >
              <Banknote className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
              <span className="truncate sm:hidden">Partisipasi</span>
              <span className="hidden sm:inline">Bayar Partisipasi</span>
            </button>

            <button
              type="button"
              onClick={() => setFormMode("personal")}
              className={`flex items-center justify-center gap-1 rounded-lg px-1.5 py-2 text-[10.5px] font-bold leading-tight transition sm:inline-flex sm:gap-1.5 sm:rounded-xl sm:px-3.5 sm:text-xs ${
                formMode === "personal"
                  ? "bg-violet-600 text-white shadow-lg"
                  : "border border-violet-500/40 bg-violet-500/10 text-violet-300 hover:bg-violet-500/20"
              }`}
            >
              <User className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
              <span className="truncate sm:hidden">Pribadi</span>
              <span className="hidden sm:inline">Pengeluaran Pribadi</span>
            </button>
          </div>

          {formMode === "expense" ? (
            <form
              onSubmit={handleAddExpense}
              className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-12"
            >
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
            </form>
          ) : formMode === "participation" ? (
            <form
              onSubmit={handleAddContribution}
              className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-12"
            >
              <div className="sm:col-span-3">
                <label className="mb-1 block text-[11px] font-semibold text-zinc-400">
                  Member yang Bayar
                </label>
                <select
                  value={fromUserId || (currentUserId ? String(currentUserId) : "")}
                  onChange={(e) => setFromUserId(e.target.value)}
                  className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-2.5 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
                >
                  {participants.map((p) => (
                    <option key={p.user_id} value={p.user_id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-3">
                <label className="mb-1 block text-[11px] font-semibold text-zinc-400">
                  Setor Ke (Penerima)
                </label>
                <select
                  value={toUserId}
                  onChange={(e) => setToUserId(e.target.value)}
                  className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-2.5 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
                >
                  {participants.map((p) => (
                    <option key={p.user_id} value={p.user_id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-semibold text-zinc-400">
                  Nominal (Rp)
                </label>
                <input
                  type="number"
                  required
                  min={100}
                  step={100}
                  value={contribAmount}
                  onChange={(e) => setContribAmount(e.target.value)}
                  placeholder="50000"
                  className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-semibold text-zinc-400">
                  Catatan
                </label>
                <input
                  type="text"
                  value={contribNote}
                  onChange={(e) => setContribNote(e.target.value)}
                  placeholder="Transfer BCA / Tunai"
                  className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="flex items-end sm:col-span-2">
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-xl bg-emerald-600 px-3 py-2 text-sm font-bold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                >
                  {submitting ? "Simpan..." : "Bayar"}
                </button>
              </div>
            </form>
          ) : canManagePersonal ? (
            <form
              onSubmit={handleAddPersonalExpense}
              className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-12"
            >
              <div className="sm:col-span-3">
                <label className="mb-1 block text-[11px] font-semibold text-zinc-400">
                  Pilih Member (Satu per Satu)
                </label>
                <select
                  value={
                    personalUserId ||
                    (participants[0]?.user_id ? String(participants[0].user_id) : "")
                  }
                  onChange={(e) => setPersonalUserId(e.target.value)}
                  className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-2.5 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
                >
                  {participants.map((p) => (
                    <option key={p.user_id} value={p.user_id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-5">
                <label className="mb-1 block text-[11px] font-semibold text-zinc-400">
                  Pengeluaran Pribadi Member
                </label>
                <input
                  type="text"
                  required
                  value={personalTitle}
                  onChange={(e) => setPersonalTitle(e.target.value)}
                  placeholder="Contoh: Bensin Pribadi / Rokok / Camilan"
                  className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-violet-500 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-semibold text-zinc-400">
                  Nominal (Rp)
                </label>
                <input
                  type="number"
                  required
                  min={100}
                  step={100}
                  value={personalAmount}
                  onChange={(e) => setPersonalAmount(e.target.value)}
                  placeholder="35000"
                  className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-violet-500 focus:outline-none"
                />
              </div>

              <div className="flex items-end sm:col-span-2">
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-xl bg-violet-600 px-3 py-2 text-sm font-bold text-white transition hover:bg-violet-500 disabled:opacity-50"
                >
                  {submitting ? "Simpan..." : "Catat Pribadi"}
                </button>
              </div>
            </form>
          ) : (
            <div className="mt-3 rounded-xl border border-violet-500/30 bg-violet-500/5 px-3.5 py-2.5 text-xs text-violet-200">
              Hanya <strong>Admin</strong> atau <strong>Bendahara</strong> touring yang dapat menambah, mengedit, dan menghapus catatan pengeluaran pribadi member.
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-zinc-800 bg-obsidian-900 p-4 text-xs text-zinc-400">
          Gabung ke dalam rombongan terlebih dahulu untuk mencatat pengeluaran patungan.
        </div>
      )}

      {/* List Pengeluaran & Tagihan Masing-Masing Member (Tampil setelah ada pengeluaran/partisipasi) */}
      {(expenses.length > 0 || contributions.length > 0) && (
        <div className="rounded-2xl border border-zinc-800 bg-obsidian-900 p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-bold text-white">
            <UserCheck className="h-4 w-4 text-orange-400" />
            Rincian Pengeluaran &amp; Share Per Member
          </h3>
          <span className="text-xs text-zinc-400">
            {settlement.balances.length} rider
          </span>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          {settlement.balances.map((b) => {
            const memberExpenses = expenses.filter(
              (e) => e.paid_by === b.user_id
            );
            const memberPayments = contributions.filter(
              (c) => c.from_user_id === b.user_id
            );
            return (
              <div
                key={b.user_id}
                className="flex flex-col justify-between rounded-xl border border-zinc-800 bg-obsidian-950 p-3.5"
              >
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-white">{b.name}</p>
                      <p className="text-[11px] text-zinc-400">{b.motor_type}</p>
                    </div>
                    <span
                      className={`rounded-lg border px-2 py-0.5 font-mono text-xs font-bold ${
                        b.net > 1
                          ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                          : b.net < -1
                          ? "border-red-500/40 bg-red-500/15 text-red-300"
                          : "border-zinc-700 bg-obsidian-900 text-zinc-300"
                      }`}
                    >
                      {b.net > 1
                        ? `Terima +${formatRupiah(b.net)}`
                        : b.net < -1
                        ? `Kurang ${formatRupiah(Math.abs(b.net))}`
                        : "Lunas / Impas"}
                    </span>
                  </div>

                  <div className="mt-2.5 grid grid-cols-3 gap-1.5 rounded-lg border border-zinc-800/80 bg-obsidian-900 p-2 text-[10px] sm:text-[11px]">
                    <div>
                      <span className="block text-zinc-500">Talangan</span>
                      <span className="font-mono font-semibold text-zinc-200">
                        {formatRupiah(b.paid)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-zinc-500">Partisipasi</span>
                      <span className="font-mono font-semibold text-emerald-300">
                        {formatRupiah(b.contribution_paid)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-zinc-500">Jatah Rata</span>
                      <span className="font-mono font-semibold text-orange-300">
                        {formatRupiah(b.share)}
                      </span>
                    </div>
                  </div>

                  {/* Daftar pengeluaran milik member ini */}
                  <div className="mt-2.5 space-y-1.5 text-[11px]">
                    {memberExpenses.length === 0 && memberPayments.length === 0 ? (
                      <p className="text-zinc-500">
                        Belum ada catatan pengeluaran dari {b.name}.
                      </p>
                    ) : (
                      <>
                        {memberExpenses.map((me) => {
                          const canModifyMe =
                            isCreator ||
                            canManagePersonal ||
                            currentUserId === me.paid_by;
                          const isEditingMe = editingExpenseId === me.id;
                          return isEditingMe ? (
                            <div
                              key={`me-${me.id}`}
                              className="space-y-1.5 rounded-lg border border-orange-500/40 bg-obsidian-900 p-2"
                            >
                              <div className="flex gap-1.5">
                                <input
                                  type="text"
                                  value={editExpenseTitle}
                                  onChange={(e) =>
                                    setEditExpenseTitle(e.target.value)
                                  }
                                  className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-obsidian-950 px-2 py-1 text-xs text-white"
                                />
                                <input
                                  type="number"
                                  value={editExpenseAmount}
                                  onChange={(e) =>
                                    setEditExpenseAmount(e.target.value)
                                  }
                                  className="w-24 rounded-lg border border-zinc-700 bg-obsidian-950 px-2 py-1 text-xs text-white"
                                />
                              </div>
                              <div className="flex justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setEditingExpenseId(null)}
                                  className="rounded-md border border-zinc-700 px-2 py-1 text-[10px] text-zinc-300"
                                >
                                  Batal
                                </button>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() =>
                                    void handleSaveEditExpense(me.id)
                                  }
                                  className="rounded-md bg-orange-600 px-2.5 py-1 text-[10px] font-bold text-white"
                                >
                                  Simpan
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div
                              key={`me-${me.id}`}
                              className="flex items-center justify-between gap-2 text-zinc-300"
                            >
                              <span className="truncate">• {me.title}</span>
                              <div className="flex shrink-0 items-center gap-1">
                                <span className="font-mono text-orange-300">
                                  {formatRupiah(me.amount)}
                                </span>
                                {canModifyMe && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingExpenseId(me.id);
                                        setEditExpenseTitle(me.title);
                                        setEditExpenseAmount(String(me.amount));
                                        setEditExpensePaidBy(
                                          String(me.paid_by)
                                        );
                                      }}
                                      aria-label="Edit pengeluaran"
                                      className="rounded p-0.5 text-zinc-400 hover:bg-orange-500/15 hover:text-orange-300"
                                    >
                                      <Pencil className="h-3 w-3" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={deletingId === `exp-${me.id}`}
                                      onClick={() => void handleDeleteExpense(me)}
                                      aria-label="Hapus pengeluaran"
                                      className="rounded p-0.5 text-zinc-400 hover:bg-red-500/15 hover:text-red-400"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })}
                        {memberPayments.map((mp) => {
                          const canDelPay =
                            isCreator ||
                            canManagePersonal ||
                            currentUserId === mp.from_user_id ||
                            currentUserId === mp.to_user_id;
                          return (
                            <div
                              key={`mp-${mp.id}`}
                              className="flex items-center justify-between gap-2 text-emerald-300"
                            >
                              <span className="truncate">
                                • Bayar ke {mp.to_name}
                              </span>
                              <div className="flex shrink-0 items-center gap-1">
                                <span className="font-mono">
                                  {formatRupiah(mp.amount)}
                                </span>
                                {canDelPay && (
                                  <button
                                    type="button"
                                    disabled={deletingId === `con-${mp.id}`}
                                    onClick={() =>
                                      void handleDeleteContribution(mp)
                                    }
                                    aria-label="Hapus partisipasi"
                                    className="rounded p-0.5 text-zinc-400 hover:bg-red-500/15 hover:text-red-400"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </>
                    )}

                    {quickMemberUserId === b.user_id && (
                      <div className="mt-2 space-y-1.5 rounded-lg border border-orange-500/40 bg-obsidian-900 p-2">
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            value={quickTitle}
                            onChange={(e) => setQuickTitle(e.target.value)}
                            placeholder={`Catatan biaya ${b.name}...`}
                            className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-obsidian-950 px-2 py-1 text-xs text-white"
                          />
                          <input
                            type="number"
                            value={quickAmount}
                            onChange={(e) => setQuickAmount(e.target.value)}
                            placeholder="Nominal"
                            className="w-24 rounded-lg border border-zinc-700 bg-obsidian-950 px-2 py-1 text-xs text-white"
                          />
                        </div>
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setQuickMemberUserId(null)}
                            className="rounded-md border border-zinc-700 px-2 py-1 text-[10px] text-zinc-300"
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() =>
                              void handleQuickAddForMember(b.user_id)
                            }
                            className="rounded-md bg-orange-600 px-2.5 py-1 text-[10px] font-bold text-white"
                          >
                            Simpan
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-zinc-800/80 pt-2.5">
                  <button
                    type="button"
                    onClick={() => handleShareToMember(b.user_id, false)}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-600/90 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-emerald-500"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    Share WA {b.name.split(" ")[0]}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleShareToMember(b.user_id, true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-obsidian-900 px-2 py-1.5 text-[11px] font-semibold text-zinc-300 hover:bg-zinc-800"
                  >
                    {copiedKey === `member-${b.user_id}` ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    Salin
                  </button>
                  {(isCreator ||
                    canManagePersonal ||
                    currentUserId === b.user_id) && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          if (memberExpenses.length > 0) {
                            const firstExp = memberExpenses[0];
                            setEditingExpenseId(firstExp.id);
                            setEditExpenseTitle(firstExp.title);
                            setEditExpenseAmount(String(firstExp.amount));
                            setEditExpensePaidBy(String(firstExp.paid_by));
                          } else {
                            setQuickMemberUserId(
                              quickMemberUserId === b.user_id ? null : b.user_id
                            );
                            setQuickTitle("");
                            setQuickAmount("");
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-orange-500/40 bg-orange-500/10 px-2 py-1.5 text-[11px] font-semibold text-orange-300 hover:bg-orange-500/20"
                      >
                        <Pencil className="h-3 w-3" />
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === `member-${b.user_id}`}
                        onClick={() =>
                          void handleDeleteMemberRecords(b.user_id, b.name)
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2 py-1.5 text-[11px] font-semibold text-red-300 hover:bg-red-500/20 disabled:opacity-40"
                      >
                        <Trash2 className="h-3 w-3" />
                        Hapus
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        </div>
      )}

      {/* Catatan Pengeluaran Pribadi Per Member (Kelola Admin & Bendahara + Share WA) */}
      <div className="rounded-2xl border border-violet-500/30 bg-obsidian-900 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-white">
              <User className="h-4 w-4 text-violet-400" />
              Pengeluaran Pribadi Per Member
            </h3>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              Dicatat terpisah per rider (tidak masuk hitungan bagi rata rombongan). Dikelola oleh Admin &amp; Bendahara.
            </p>
          </div>
          <span className="rounded-lg border border-violet-500/30 bg-violet-500/10 px-2.5 py-1 text-xs font-bold text-violet-300">
            {personalExpenses.length} catatan
          </span>
        </div>

        {personalGroups.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-zinc-800 py-5 text-center text-xs text-zinc-400">
            Belum ada catatan pengeluaran pribadi member pada touring ini.
          </p>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            {personalGroups.map((group) => (
              <div
                key={group.user_id}
                className="flex flex-col justify-between rounded-xl border border-zinc-800 bg-obsidian-950 p-3.5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 border-b border-zinc-800/80 pb-2.5">
                    <div>
                      <p className="text-sm font-bold text-white">
                        {group.member_name}
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        {group.member_motor}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="block text-[10px] uppercase tracking-wider text-zinc-500">
                        Total Pribadi
                      </span>
                      <span className="font-mono text-sm font-extrabold text-violet-300">
                        {formatRupiah(group.total)}
                      </span>
                    </div>
                  </div>

                  <div className="mt-2.5 space-y-2">
                    {group.items.map((item) => {
                      const isEditing = editingPersonalId === item.id;
                      return (
                        <div
                          key={item.id}
                          className="rounded-lg border border-zinc-800/80 bg-obsidian-900/70 px-2.5 py-2 text-xs"
                        >
                          {isEditing ? (
                            <div className="space-y-2">
                              <select
                                value={editPersonalUserId}
                                onChange={(e) =>
                                  setEditPersonalUserId(e.target.value)
                                }
                                className="w-full rounded-lg border border-zinc-700 bg-obsidian-950 px-2 py-1.5 text-xs text-white"
                              >
                                {participants.map((p) => (
                                  <option key={p.user_id} value={p.user_id}>
                                    {p.name}
                                  </option>
                                ))}
                              </select>
                              <div className="flex gap-1.5">
                                <input
                                  type="text"
                                  value={editPersonalTitle}
                                  onChange={(e) =>
                                    setEditPersonalTitle(e.target.value)
                                  }
                                  className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-obsidian-950 px-2 py-1 text-xs text-white"
                                />
                                <input
                                  type="number"
                                  value={editPersonalAmount}
                                  onChange={(e) =>
                                    setEditPersonalAmount(e.target.value)
                                  }
                                  className="w-24 rounded-lg border border-zinc-700 bg-obsidian-950 px-2 py-1 text-xs text-white"
                                />
                              </div>
                              <div className="flex justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setEditingPersonalId(null)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300"
                                >
                                  <X className="h-3 w-3" />
                                  Batal
                                </button>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() =>
                                    void handleSaveEditPersonal(item.id)
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-2.5 py-1 text-[11px] font-bold text-white"
                                >
                                  <Check className="h-3 w-3" />
                                  Simpan
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-zinc-100">
                                  {item.title}
                                </p>
                                <p className="text-[10px] text-zinc-500">
                                  Oleh {item.created_by_name} •{" "}
                                  {formatDateTimeID(item.created_at)}
                                </p>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <span className="font-mono font-bold text-violet-300">
                                  {formatRupiah(item.amount)}
                                </span>
                                {canManagePersonal && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingPersonalId(item.id);
                                        setEditPersonalTitle(item.title);
                                        setEditPersonalAmount(
                                          String(item.amount)
                                        );
                                        setEditPersonalUserId(
                                          String(item.user_id)
                                        );
                                      }}
                                      aria-label="Edit pengeluaran pribadi"
                                      className="rounded-md p-1 text-zinc-400 hover:bg-violet-500/15 hover:text-violet-300"
                                    >
                                      <Pencil className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={deletingId === `per-${item.id}`}
                                      onClick={() =>
                                        void handleDeletePersonal(item)
                                      }
                                      aria-label="Hapus pengeluaran pribadi"
                                      className="rounded-md p-1 text-zinc-400 hover:bg-red-500/15 hover:text-red-400"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="mt-3 flex items-center gap-2 border-t border-zinc-800/80 pt-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      handleSharePersonalMember(group.user_id, false)
                    }
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600/90 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-emerald-500"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    Share ke WA {group.member_name.split(" ")[0]}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleSharePersonalMember(group.user_id, true)
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-obsidian-900 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-300 hover:bg-zinc-800"
                  >
                    {copiedKey === `personal-${group.user_id}` ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    Salin
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Dua Kolom: Log Nota & Rekomendasi Transfer Pelunasan */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          {/* Tabel Fluid Log Pengeluaran */}
          <div className="rounded-2xl border border-zinc-800 bg-obsidian-900 p-4">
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
                                disabled={deletingId === `exp-${exp.id}`}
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

          {/* Riwayat Bayar Partisipasi */}
          {contributions.length > 0 && (
            <div className="rounded-2xl border border-zinc-800 bg-obsidian-900 p-4">
              <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                <Banknote className="h-4 w-4 text-emerald-400" />
                Riwayat Bayar Partisipasi
              </h3>
              <div className="mt-3 space-y-2">
                {contributions.map((item) => {
                  const canDelete =
                    isCreator ||
                    currentUserId === item.from_user_id ||
                    currentUserId === item.to_user_id;
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-obsidian-950 px-3 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-zinc-100">
                          {item.from_name} &rarr; {item.to_name}
                        </p>
                        <p className="text-[11px] text-zinc-400">
                          {item.note || "Bayar Partisipasi"} •{" "}
                          {formatDateTimeID(item.created_at)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-emerald-400">
                          {formatRupiah(item.amount)}
                        </span>
                        {canDelete && (
                          <button
                            type="button"
                            disabled={deletingId === `con-${item.id}`}
                            onClick={() => void handleDeleteContribution(item)}
                            className="rounded-lg p-1 text-zinc-400 hover:bg-red-500/15 hover:text-red-400"
                            aria-label="Hapus partisipasi"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Ringkasan Pelunasan */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-zinc-800 bg-obsidian-900 p-4">
            <h3 className="flex items-center gap-2 text-sm font-bold text-white">
              <ArrowRightLeft className="h-4 w-4 text-emerald-400" />
              Siapa Bayar Siapa (Sisa Pelunasan)
            </h3>

            {settlement.transfers.length === 0 ? (
              <p className="mt-3 text-xs text-zinc-400">
                {settlement.total_amount === 0
                  ? "Belum ada perhitungan transfer karena total biaya masih Rp0."
                  : "Semua peserta sudah impas / lunas."}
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
        </div>
      </div>
    </div>
  );
}
