"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  ClipboardList,
  Clock,
  Flag,
  Gauge,
  Lock,
  LogOut,
  MapPin,
  Radio,
  RefreshCw,
  Trash2,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import { CustomSelect } from "@/components/CustomSelect";
import { ExpensesTab } from "@/components/ExpensesTab";
import { LiveRadarTab, type TourTargetPatch } from "@/components/LiveRadarTab";
import {
  ParticipantsTab,
  type ParticipantItem,
} from "@/components/ParticipantsTab";
import { useApp } from "@/components/ToastProvider";
import { TripDetailReport } from "@/components/TripDetailReport";
import { getCachedEntry, invalidateCacheByPrefix, setCached } from "@/lib/cache";
import {
  STATUS_META,
  TOUR_STATUSES,
  formatDateTimeID,
  type TourRole,
  type TourStatus,
} from "@/lib/constants";
import type {
  ParticipationPaymentItem,
  PersonalExpenseItem,
  SettlementExpense,
  SettlementSummary,
} from "@/lib/settlements";

interface TourSummaryInfo {
  id: number;
  tour_code: string;
  title: string;
  date: string;
  meeting_point: string;
  meeting_lat?: number | null;
  meeting_lng?: number | null;
  destination: string;
  dest_lat?: number | null;
  dest_lng?: number | null;
  return_mode?: boolean;
  distance_km: number;
  status: string;
  created_by: number;
  creator_name: string;
}

interface TourDetailData {
  tour: TourSummaryInfo;
  participants: ParticipantItem[];
  pending_participants?: ParticipantItem[];
  expenses: SettlementExpense[];
  contributions?: ParticipationPaymentItem[];
  personal_expenses?: PersonalExpenseItem[];
  settlement: SettlementSummary;
}

interface LockedTourGate {
  tour: TourSummaryInfo;
  join_status: string;
  message: string;
}

type ActiveTab = "participants" | "radar" | "expenses";

export default function TourDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user, showToast, confirmAction } = useApp();

  const tourId = Number(params?.id);
  const [activeTab, setActiveTab] = useState<ActiveTab>("participants");
  const [detail, setDetail] = useState<TourDetailData | null>(null);
  const [lockedGate, setLockedGate] = useState<LockedTourGate | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<boolean>(false);
  const [tripReportModalOpen, setTripReportModalOpen] = useState<boolean>(false);

  const loadDetail = useCallback(
    async (force = false) => {
      if (!Number.isInteger(tourId) || tourId <= 0) {
        setErrorMsg("ID touring tidak valid.");
        setLoading(false);
        return;
      }

      const cacheKey = `tour:${tourId}`;
      const cached = !force ? getCachedEntry<TourDetailData>(cacheKey, 15 * 1000) : null;
      if (cached) {
        setDetail(cached.value);
        setLockedGate(null);
        setLoading(false);
        setErrorMsg(null);
        if (cached.fresh) {
          return;
        }
      } else {
        setLoading(true);
      }

      setErrorMsg(null);
      try {
        const res = await fetch(`/api/tours/${tourId}`, { cache: "no-store" });
        const json = await res.json();
        if (res.status === 403 && json?.access_denied && json?.tour_preview) {
          setDetail(null);
          setLockedGate({
            tour: json.tour_preview as TourSummaryInfo,
            join_status: String(json.join_status ?? "none"),
            message: String(json.error ?? "Akses terbatas untuk member touring ini."),
          });
          return;
        }
        if (!res.ok) {
          if (!cached) {
            setErrorMsg(json?.error ?? "Gagal memuat detail touring.");
          }
          return;
        }
        setLockedGate(null);
        setCached(cacheKey, json as TourDetailData);
        setDetail(json as TourDetailData);
      } catch {
        if (!cached) {
          setErrorMsg("Koneksi gagal saat memuat detail touring.");
        }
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
  const myParticipant = useMemo(
    () =>
      user && detail
        ? detail.participants.find((p) => p.user_id === user.id) ?? null
        : null,
    [user, detail]
  );
  const canManagePersonalExpenses = Boolean(
    user && (user.role === "admin" || myParticipant?.role === "Bendahara")
  );
  const sosCount = useMemo(
    () => detail?.participants.filter((p) => p.is_sos).length ?? 0,
    [detail]
  );
  const pendingList = detail?.pending_participants ?? [];

  const handleJoin = async () => {
    if (!user) {
      showToast("Silakan login terlebih dahulu untuk bergabung.", "info");
      router.push("/login");
      return;
    }
    if (actionBusy) return;

    // Optimistic immediate feedback
    if (lockedGate) {
      setLockedGate((prev) =>
        prev
          ? {
              ...prev,
              join_status: user.role === "admin" ? "approved" : "pending",
            }
          : prev
      );
    }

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
        await loadDetail(true);
        return;
      }
      invalidateCacheByPrefix("tours:");
      invalidateCacheByPrefix(`tour:${tourId}`);
      await loadDetail(true);
      showToast(
        data?.pending_approval
          ? "Permintaan gabung dikirim! Menunggu verifikasi Admin."
          : "Anda resmi bergabung dalam rombongan!",
        data?.pending_approval ? "info" : "success"
      );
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
        "Anda akan dihapus dari daftar peserta dan tidak bisa membuka Live Radar touring ini sebelum bergabung lagi.",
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
      if (nextStatus === "completed") {
        setActiveTab((prev) => (prev === "radar" ? "participants" : prev));
        setTripReportModalOpen(true);
        void loadDetail(true);
      }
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

  const handleVerificationHandled = useCallback(
    (participantId: number, decision: "approved" | "rejected") => {
      invalidateCacheByPrefix("tours:");
      invalidateCacheByPrefix(`tour:${tourId}`);
      setDetail((prev) => {
        if (!prev) return prev;
        const target = (prev.pending_participants ?? []).find(
          (p) => p.id === participantId
        );
        const nextPending = (prev.pending_participants ?? []).filter(
          (p) => p.id !== participantId
        );
        const nextParticipants =
          decision === "approved" && target
            ? [...prev.participants, { ...target, approval_status: "approved" }]
            : prev.participants;
        return {
          ...prev,
          participants: nextParticipants,
          pending_participants: nextPending,
        };
      });
    },
    [tourId]
  );

  const handleTourTargetUpdated = useCallback(
    (next: TourTargetPatch) => {
      if (next.status) {
        invalidateCacheByPrefix("tours:");
      }
      setDetail((prev) => {
        if (!prev) return prev;
        const updated = {
          ...prev,
          tour: {
            ...prev.tour,
            ...(next.status !== undefined ? { status: next.status } : {}),
            ...(next.destination !== undefined
              ? { destination: next.destination }
              : {}),
            ...(next.dest_lat !== undefined ? { dest_lat: next.dest_lat } : {}),
            ...(next.dest_lng !== undefined ? { dest_lng: next.dest_lng } : {}),
            ...(next.meeting_point !== undefined
              ? { meeting_point: next.meeting_point }
              : {}),
            ...(next.meeting_lat !== undefined
              ? { meeting_lat: next.meeting_lat }
              : {}),
            ...(next.meeting_lng !== undefined
              ? { meeting_lng: next.meeting_lng }
              : {}),
            ...(next.return_mode !== undefined
              ? { return_mode: next.return_mode }
              : {}),
          },
        };
        setCached(`tour:${tourId}`, updated);
        return updated;
      });
    },
    [tourId]
  );

  const handleParticipantsSynced = useCallback(
    (nextParticipants: ParticipantItem[]) => {
      setDetail((prev) => {
        if (!prev) return prev;
        const avatarByUserId = new Map<
          number,
          { avatar_url: string | null; tandem_partner_avatar: string | null }
        >();
        for (const existing of prev.participants) {
          avatarByUserId.set(existing.user_id, {
            avatar_url: existing.avatar_url ?? null,
            tandem_partner_avatar: existing.tandem_partner_avatar ?? null,
          });
        }
        const mergedParticipants = nextParticipants.map((item) => {
          const cached = avatarByUserId.get(item.user_id);
          return {
            ...item,
            avatar_url: item.avatar_url ?? cached?.avatar_url ?? null,
            tandem_partner_avatar:
              item.tandem_partner_avatar ?? cached?.tandem_partner_avatar ?? null,
          };
        });
        const next = { ...prev, participants: mergedParticipants };
        setCached(`tour:${tourId}`, next);
        return next;
      });
    },
    [tourId]
  );

  const handleFinanceUpdated = useCallback(
    (
      nextExpenses: SettlementExpense[],
      nextContributions: ParticipationPaymentItem[],
      nextSettlement: SettlementSummary,
      nextPersonalExpenses?: PersonalExpenseItem[]
    ) => {
      invalidateCacheByPrefix(`tour:${tourId}`);
      setDetail((prev) => {
        if (!prev) return prev;
        const next = {
          ...prev,
          expenses: nextExpenses,
          contributions: nextContributions,
          personal_expenses: nextPersonalExpenses ?? prev.personal_expenses,
          settlement: nextSettlement,
        };
        setCached(`tour:${tourId}`, next);
        return next;
      });
    },
    [tourId]
  );

  if (loading && !detail && !lockedGate) {
    return (
      <div className="space-y-4">
        <div className="h-44 animate-pulse rounded-2xl border border-zinc-800 bg-obsidian-900" />
        <div className="h-80 animate-pulse rounded-2xl border border-zinc-800 bg-obsidian-900" />
      </div>
    );
  }

  // Gerbang Khusus Member (Req #4 & #5)
  if (lockedGate) {
    const preview = lockedGate.tour;
    const isPending = lockedGate.join_status === "pending";
    const isRejected = lockedGate.join_status === "rejected";
    const statusMeta =
      STATUS_META[preview.status as TourStatus] ?? STATUS_META.upcoming;

    return (
      <div className="mx-auto max-w-xl space-y-5">
        <Link
          href="/"
          prefetch={true}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-obsidian-900 px-3 py-2 text-xs font-semibold text-zinc-300 transition hover:border-orange-500/40 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Semua Jadwal
        </Link>

        <div className="rounded-3xl border border-zinc-800 bg-obsidian-900 p-6 shadow-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg border border-zinc-700 bg-obsidian-950 px-2.5 py-1 font-mono text-xs font-bold text-zinc-200">
              {preview.tour_code}
            </span>
            <span
              className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${statusMeta.badgeClass}`}
            >
              {statusMeta.label}
            </span>
          </div>

          <h1 className="mt-3 text-xl font-extrabold text-white">
            {preview.title}
          </h1>

          <div className="mt-3 space-y-1.5 text-xs text-zinc-300 sm:text-sm">
            <p className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-orange-400" />
              {formatDateTimeID(preview.date)}
            </p>
            <p className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-amber-400" />
              Tikum: {preview.meeting_point}
            </p>
            <p className="flex items-center gap-2">
              <Flag className="h-4 w-4 text-red-400" />
              Tujuan: {preview.destination} ({preview.distance_km} km)
            </p>
          </div>

          <div className="mt-5 rounded-2xl border border-orange-500/30 bg-obsidian-950 p-4 text-center">
            <Lock className="mx-auto h-8 w-8 text-orange-400" />
            <h2 className="mt-2 text-sm font-bold text-white">
              Akses Detail &amp; Live Radar Terbatas
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-zinc-400">
              {isPending
                ? "Permintaan gabung Anda sudah masuk dan sedang menunggu persetujuan Admin."
                : isRejected
                ? "Permintaan gabung Anda sebelumnya ditolak. Anda bisa mengajukan ulang atau menghubungi Admin."
                : lockedGate.message}
            </p>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {isPending ? (
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-2.5 text-xs font-bold text-amber-300">
                  <Clock className="h-4 w-4" />
                  Menunggu Verifikasi Admin
                </span>
              ) : (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={handleJoin}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-red-600 px-5 py-2.5 text-xs font-bold text-white shadow-glow transition hover:brightness-110 disabled:opacity-50"
                >
                  <UserPlus className="h-4 w-4" />
                  {actionBusy ? "Mengirim..." : "Ajukan Gabung Rombongan"}
                </button>
              )}

              <button
                type="button"
                onClick={() => void loadDetail(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-obsidian-800 px-3.5 py-2.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-700"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Cek Status
              </button>
            </div>
          </div>
        </div>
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

  const {
    tour,
    participants,
    expenses,
    contributions = [],
    personal_expenses = [],
    settlement,
  } = detail;
  const statusMeta =
    STATUS_META[tour.status as TourStatus] ?? STATUS_META.upcoming;

  return (
    <div className="space-y-5">
      {/* Top Back Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/"
          prefetch={true}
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
              {tour.status === "completed" && (
                <button
                  type="button"
                  onClick={() => setTripReportModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-1 text-xs font-extrabold text-emerald-300 transition hover:bg-emerald-600 hover:text-white"
                >
                  <ClipboardList className="h-3.5 w-3.5" />
                  Lihat Detail Perjalanan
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

          <div className="flex flex-wrap items-center gap-2 lg:flex-col lg:items-end">
            {isCreator ? (
              <div className="flex flex-wrap items-center gap-2">
                <CustomSelect
                  ariaLabel="Ubah status touring"
                  disabled={actionBusy}
                  value={tour.status}
                  onChange={(val) => void handleStatusChange(val as TourStatus)}
                  menuAlign="right"
                  options={TOUR_STATUSES.map((st) => ({
                    value: st,
                    label: `Status: ${STATUS_META[st].label}`,
                  }))}
                  className="rounded-xl border border-zinc-700 bg-obsidian-950 px-3 py-2 text-xs font-semibold text-zinc-100"
                />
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
          {isCreator && pendingList.length > 0 && (
            <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-extrabold text-obsidian-950">
              {pendingList.length}
            </span>
          )}
        </button>

        <button
          type="button"
          disabled={tour.status === "completed"}
          onClick={() => {
            if (tour.status !== "completed") {
              setActiveTab("radar");
            }
          }}
          className={`flex items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-bold transition sm:text-sm disabled:cursor-not-allowed disabled:opacity-45 ${
            tour.status === "completed"
              ? "bg-obsidian-950 text-zinc-500"
              : activeTab === "radar"
              ? "bg-gradient-to-r from-orange-500 to-red-600 text-white shadow-glow"
              : sosCount > 0
              ? "bg-red-500/15 text-red-300 hover:bg-red-500/25"
              : "text-zinc-400 hover:bg-obsidian-800 hover:text-zinc-200"
          }`}
        >
          <Radio className="h-4 w-4 shrink-0" />
          <span>{tour.status === "completed" ? "Radar Ditutup" : "Live Radar"}</span>
          {tour.status !== "completed" && sosCount > 0 && (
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
          pendingParticipants={pendingList}
          destLat={tour.dest_lat ?? null}
          destLng={tour.dest_lng ?? null}
          onRoleUpdated={handleRoleUpdated}
          onVerificationHandled={handleVerificationHandled}
          onParticipantsUpdated={handleParticipantsSynced}
        />
      )}

      {activeTab === "radar" && (
        <LiveRadarTab
          tourId={tour.id}
          tourTitle={tour.title}
          tourCode={tour.tour_code}
          tourStatus={tour.status}
          destinationName={tour.destination}
          destLat={tour.dest_lat ?? null}
          destLng={tour.dest_lng ?? null}
          meetingPointName={tour.meeting_point}
          meetingLat={tour.meeting_lat ?? null}
          meetingLng={tour.meeting_lng ?? null}
          returnMode={Boolean(tour.return_mode)}
          isJoined={isJoined}
          currentUserId={user?.id ?? null}
          participants={participants}
          onParticipantsSynced={handleParticipantsSynced}
          onTourTargetUpdated={handleTourTargetUpdated}
          onTripFinished={() => {
            setActiveTab("participants");
            setTripReportModalOpen(true);
            void loadDetail(true);
          }}
        />
      )}

      {activeTab === "expenses" && (
        <ExpensesTab
          tourId={tour.id}
          tourTitle={tour.title}
          tourCode={tour.tour_code}
          destination={tour.destination}
          tourDate={tour.date}
          tourCreatorId={tour.created_by}
          isJoined={isJoined || isCreator}
          isCreator={isCreator}
          canManagePersonal={canManagePersonalExpenses}
          currentUserId={user?.id ?? null}
          participants={participants}
          expenses={expenses}
          contributions={contributions}
          personalExpenses={personal_expenses}
          settlement={settlement}
          onUpdated={handleFinanceUpdated}
        />
      )}

      {/* Ringkasan Detail Perjalanan Otomatis saat Touring Selesai */}
      {tour.status === "completed" && (
        <TripDetailReport
          tour={tour}
          participants={participants}
          expenses={expenses}
          contributions={contributions}
          personalExpenses={personal_expenses}
          settlement={settlement}
        />
      )}

      {/* Modal Detail Perjalanan (otomatis terbuka saat menekan Selesaikan Perjalanan) */}
      {tripReportModalOpen && (
        <TripDetailReport
          isModal
          tour={tour}
          participants={participants}
          expenses={expenses}
          contributions={contributions}
          personalExpenses={personal_expenses}
          settlement={settlement}
          onClose={() => setTripReportModalOpen(false)}
        />
      )}
    </div>
  );
}
