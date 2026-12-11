"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Flag,
  Gauge,
  LogOut,
  MapPin,
  Radio,
  RefreshCw,
  Trash2,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import {
  ExpensesTab,
} from "@/components/ExpensesTab";
import { LiveRadarTab } from "@/components/LiveRadarTab";
import {
  ParticipantsTab,
  type ParticipantItem,
} from "@/components/ParticipantsTab";
import { useApp } from "@/components/ToastProvider";
import { getCached, invalidateCacheByPrefix, setCached } from "@/lib/cache";
import {
  STATUS_META,
  TOUR_STATUSES,
  formatDateTimeID,
  type TourRole,
  type TourStatus,
} from "@/lib/constants";
import type { SettlementExpense, SettlementSummary } from "@/lib/settlements";

interface TourDetailData {
  tour: {
    id: number;
    tour_code: string;
    title: string;
    date: string;
    meeting_point: string;
    destination: string;
    distance_km: number;
    status: string;
    created_by: number;
    creator_name: string;
  };
  participants: ParticipantItem[];
  expenses: SettlementExpense[];
  settlement: SettlementSummary;
}

type ActiveTab = "participants" | "radar" | "expenses";

export default function TourDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user, showToast, confirmAction } = useApp();

  const tourId = Number(params?.id);
  const [activeTab, setActiveTab] = useState<ActiveTab>("participants");
  const [detail, setDetail] = useState<TourDetailData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<boolean>(false);

  const loadDetail = useCallback(
    async (force = false) => {
      if (!Number.isInteger(tourId) || tourId <= 0) {
        setErrorMsg("ID touring tidak valid.");
        setLoading(false);
        return;
      }

      const cacheKey = `tour:${tourId}`;
      if (!force) {
        const cached = getCached<TourDetailData>(cacheKey, 20 * 1000);
        if (cached) {
          setDetail(cached);
          setLoading(false);
          setErrorMsg(null);
          return;
        }
      }

      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetch(`/api/tours/${tourId}`, { cache: "no-store" });
        const json = await res.json();
        if (!res.ok) {
          setErrorMsg(json?.error ?? "Gagal memuat detail touring.");
          return;
        }
        setCached(cacheKey, json as TourDetailData);
        setDetail(json as TourDetailData);
      } catch {
        setErrorMsg("Koneksi gagal saat memuat detail touring.");
      } finally {
        setLoading(false);
      }
    },
    [tourId]
  );

  useEffect(() => {
    void loadDetail(false);
  }, [loadDetail]);

  const isCreator = Boolean(
    user &&
      detail &&
      (detail.tour.created_by === user.id || user.role === "admin")
  );
  const isJoined = Boolean(
    user &&
      detail &&
      detail.participants.some((p) => p.user_id === user.id)
  );
  const sosCount = useMemo(
    () => detail?.participants.filter((p) => p.is_sos).length ?? 0,
    [detail]
  );

  const handleJoin = async () => {
    if (!user) {
      showToast("Silakan login terlebih dahulu untuk bergabung.", "info");
      router.push("/login");
      return;
    }
    if (actionBusy) return;
    setActionBusy(true);
    try {
      const res = await fetch(`/api/tours/${tourId}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error ?? "Gagal bergabung ke rombongan.", "error");
        return;
      }
      invalidateCacheByPrefix("tours:");
      invalidateCacheByPrefix(`tour:${tourId}`);
      await loadDetail(true);
      showToast("Anda resmi bergabung dalam rombongan!", "success");
    } catch {
      showToast("Koneksi gagal saat bergabung.", "error");
    } finally {
      setActionBusy(false);
    }
  };

  const handleLeave = async () => {
    if (actionBusy) return;
    const ok = await confirmAction({
      title: "Keluar dari Rombongan?",
      description:
        "Anda akan dihapus dari daftar peserta dan tidak muncul di Live Radar touring ini.",
      confirmLabel: "Ya, Keluar",
      danger: true,
    });
    if (!ok) return;

    setActionBusy(true);
    try {
      const res = await fetch(`/api/tours/${tourId}/join`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error ?? "Gagal keluar dari rombongan.", "error");
        return;
      }
      invalidateCacheByPrefix("tours:");
      invalidateCacheByPrefix(`tour:${tourId}`);
      await loadDetail(true);
      showToast("Anda keluar dari rombongan.", "info");
    } catch {
      showToast("Koneksi gagal saat memproses permintaan.", "error");
    } finally {
      setActionBusy(false);
    }
  };

  const handleStatusChange = async (nextStatus: TourStatus) => {
    if (!detail || !isCreator || actionBusy) return;
    const prevStatus = detail.tour.status;
    setDetail({ ...detail, tour: { ...detail.tour, status: nextStatus } });
    setActionBusy(true);

    try {
      const res = await fetch(`/api/tours/${tourId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDetail((curr) =>
          curr ? { ...curr, tour: { ...curr.tour, status: prevStatus } } : curr
        );
        showToast(data?.error ?? "Gagal mengubah status touring.", "error");
        return;
      }
      invalidateCacheByPrefix("tours:");
      invalidateCacheByPrefix(`tour:${tourId}`);
      showToast(
        `Status touring diubah menjadi ${STATUS_META[nextStatus].label}.`,
        "success"
      );
    } catch {
      setDetail((curr) =>
        curr ? { ...curr, tour: { ...curr.tour, status: prevStatus } } : curr
      );
      showToast("Koneksi gagal saat mengubah status.", "error");
    } finally {
      setActionBusy(false);
    }
  };

  const handleDeleteTour = async () => {
    if (!isCreator || actionBusy) return;
    const ok = await confirmAction({
      title: "Hapus Jadwal Touring?",
      description:
        "Seluruh data rombongan, posisi radar, dan catatan patungan di jadwal ini akan dihapus permanen.",
      confirmLabel: "Hapus Permanen",
      danger: true,
    });
    if (!ok) return;

    setActionBusy(true);
    try {
      const res = await fetch(`/api/tours/${tourId}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json();
        showToast(data?.error ?? "Gagal menghapus jadwal.", "error");
        return;
      }
      invalidateCacheByPrefix("tours:");
      invalidateCacheByPrefix(`tour:${tourId}`);
      showToast("Jadwal touring telah dihapus.", "info");
      router.push("/");
    } catch {
      showToast("Koneksi gagal saat menghapus jadwal.", "error");
    } finally {
      setActionBusy(false);
    }
  };

  const handleRoleUpdated = useCallback(
    (participantId: number, newRole: TourRole) => {
      invalidateCacheByPrefix("tours:");
      invalidateCacheByPrefix(`tour:${tourId}`);
      setDetail((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          participants: prev.participants.map((p) =>
            p.id === participantId ? { ...p, role: newRole } : p
          ),
        };
      });
    },
    [tourId]
  );

  const handleParticipantsSynced = useCallback(
    (nextParticipants: ParticipantItem[]) => {
      setDetail((prev) => {
        if (!prev) return prev;
        const next = { ...prev, participants: nextParticipants };
        setCached(`tour:${tourId}`, next);
        return next;
      });
    },
    [tourId]
  );

  const handleExpensesUpdated = useCallback(
    (nextExpenses: SettlementExpense[], nextSettlement: SettlementSummary) => {
      invalidateCacheByPrefix(`tour:${tourId}`);
      setDetail((prev) => {
        if (!prev) return prev;
        const next = {
          ...prev,
          expenses: nextExpenses,
          settlement: nextSettlement,
        };
        setCached(`tour:${tourId}`, next);
        return next;
      });
    },
    [tourId]
  );

  if (loading && !detail) {
    return (
      <div className="space-y-4">
        <div className="h-44 animate-pulse rounded-2xl border border-zinc-800 bg-obsidian-900" />
        <div className="h-80 animate-pulse rounded-2xl border border-zinc-800 bg-obsidian-900" />
      </div>
    );
  }

  if (errorMsg || !detail) {
    return (
      <div className="rounded-2xl border border-red-500/40 bg-obsidian-900 p-6 text-center">
        <p className="text-sm font-semibold text-red-300">
          {errorMsg ?? "Data touring tidak tersedia."}
        </p>
        <Link
          href="/"
          className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-obsidian-800 px-4 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-700"
        >
          <ArrowLeft className="h-4 w-4" />
          Kembali ke Beranda
        </Link>
      </div>
    );
  }

  const { tour, participants, expenses, settlement } = detail;
  const statusMeta =
    STATUS_META[tour.status as TourStatus] ?? STATUS_META.upcoming;

  return (
    <div className="space-y-5">
      {/* Top Back Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-obsidian-900 px-3 py-2 text-xs font-semibold text-zinc-300 transition hover:border-orange-500/40 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Semua Jadwal
        </Link>

        <button
          type="button"
          onClick={() => void loadDetail(true)}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-obsidian-900 px-3 py-2 text-xs font-semibold text-zinc-300 transition hover:border-orange-500/40 hover:text-orange-300 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh Data
        </button>
      </div>

      {/* Tour Summary Card */}
      <section className="rounded-3xl border border-zinc-800 bg-obsidian-900 p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg border border-zinc-700 bg-obsidian-950 px-2.5 py-1 font-mono text-xs font-bold text-zinc-200">
                {tour.tour_code}
              </span>
              <span
                className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${statusMeta.badgeClass}`}
              >
                {statusMeta.label}
              </span>
              {sosCount > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab("radar")}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-500/60 bg-red-500/20 px-2.5 py-1 text-xs font-extrabold text-red-200"
                >
                  <AlertTriangle className="h-3.5 w-3.5 animate-pulse" />
                  {sosCount} SOS AKTIF
                </button>
              )}
            </div>

            <h1 className="text-xl font-extrabold text-white sm:text-2xl">
              {tour.title}
            </h1>

            <div className="grid grid-cols-1 gap-2 text-xs text-zinc-300 sm:grid-cols-2 sm:gap-x-6 sm:text-sm">
              <div className="flex items-start gap-2">
                <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-orange-400" />
                <span>{formatDateTimeID(tour.date)}</span>
              </div>
              <div className="flex items-start gap-2">
                <Gauge className="mt-0.5 h-4 w-4 shrink-0 text-orange-400" />
                <span>
                  Jarak tempuh: <strong>{tour.distance_km} km</strong> •{" "}
                  <strong>{participants.length} rider</strong>
                </span>
              </div>
              <div className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <span>
                  <strong className="text-zinc-400">Tikum:</strong>{" "}
                  {tour.meeting_point}
                </span>
              </div>
              <div className="flex items-start gap-2">
                <Flag className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <span>
                  <strong className="text-zinc-400">Tujuan:</strong>{" "}
                  {tour.destination}
                </span>
              </div>
            </div>
          </div>

          {/* Action Controls (Creator vs Member vs Guest) */}
          <div className="flex flex-wrap items-center gap-2 lg:flex-col lg:items-end">
            {isCreator ? (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Ubah status touring"
                  disabled={actionBusy}
                  value={tour.status}
                  onChange={(e) =>
                    void handleStatusChange(e.target.value as TourStatus)
                  }
                  className="rounded-xl border border-zinc-700 bg-obsidian-950 px-3 py-2 text-xs font-semibold text-zinc-100 focus:border-orange-500 focus:outline-none"
                >
                  {TOUR_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      Status: {STATUS_META[st].label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={handleDeleteTour}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-300 transition hover:bg-red-600 hover:text-white disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Hapus
                </button>
              </div>
            ) : isJoined ? (
              <button
                type="button"
                disabled={actionBusy}
                onClick={handleLeave}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-obsidian-800 px-3.5 py-2 text-xs font-semibold text-zinc-300 transition hover:border-red-500/40 hover:text-red-300 disabled:opacity-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                Keluar Rombongan
              </button>
            ) : (
              <button
                type="button"
                disabled={actionBusy}
                onClick={handleJoin}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-red-600 px-4 py-2.5 text-xs font-bold text-white shadow-glow transition hover:brightness-110 disabled:opacity-50 sm:text-sm"
              >
                <UserPlus className="h-4 w-4" />
                {actionBusy ? "Memproses..." : "Gabung Rombongan"}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Navigation Tabs */}
      <div className="grid grid-cols-3 gap-2 rounded-2xl border border-zinc-800 bg-obsidian-900 p-1.5">
        <button
          type="button"
          onClick={() => setActiveTab("participants")}
          className={`flex items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-bold transition sm:text-sm ${
            activeTab === "participants"
              ? "bg-orange-500 text-white shadow-glow"
              : "text-zinc-400 hover:bg-obsidian-800 hover:text-zinc-200"
          }`}
        >
          <Users className="h-4 w-4 shrink-0" />
          <span>Rombongan</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("radar")}
          className={`flex items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-bold transition sm:text-sm ${
            activeTab === "radar"
              ? "bg-gradient-to-r from-orange-500 to-red-600 text-white shadow-glow"
              : sosCount > 0
              ? "bg-red-500/15 text-red-300 hover:bg-red-500/25"
              : "text-zinc-400 hover:bg-obsidian-800 hover:text-zinc-200"
          }`}
        >
          <Radio className="h-4 w-4 shrink-0" />
          <span>Live Radar</span>
          {sosCount > 0 && (
            <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
              {sosCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("expenses")}
          className={`flex items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-bold transition sm:text-sm ${
            activeTab === "expenses"
              ? "bg-orange-500 text-white shadow-glow"
              : "text-zinc-400 hover:bg-obsidian-800 hover:text-zinc-200"
          }`}
        >
          <Wallet className="h-4 w-4 shrink-0" />
          <span>Patungan</span>
        </button>
      </div>

      {/* Tab Content */}
      {activeTab === "participants" && (
        <ParticipantsTab
          tourId={tour.id}
          isCreator={isCreator}
          currentUserId={user?.id ?? null}
          participants={participants}
          onRoleUpdated={handleRoleUpdated}
        />
      )}

      {activeTab === "radar" && (
        <LiveRadarTab
          tourId={tour.id}
          tourTitle={tour.title}
          tourCode={tour.tour_code}
          isJoined={isJoined}
          currentUserId={user?.id ?? null}
          participants={participants}
          onParticipantsSynced={handleParticipantsSynced}
        />
      )}

      {activeTab === "expenses" && (
        <ExpensesTab
          tourId={tour.id}
          tourTitle={tour.title}
          tourCode={tour.tour_code}
          destination={tour.destination}
          tourDate={tour.date}
          isJoined={isJoined}
          isCreator={isCreator}
          currentUserId={user?.id ?? null}
          participants={participants}
          expenses={expenses}
          settlement={settlement}
          onUpdated={handleExpensesUpdated}
        />
      )}
    </div>
  );
}
