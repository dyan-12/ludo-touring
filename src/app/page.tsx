"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Compass,
  Power,
  Radio,
  RefreshCw,
  Search,
} from "lucide-react";
import { CreateTourModal } from "@/components/CreateTourModal";
import { useApp } from "@/components/ToastProvider";
import { TourCard, type TourListItem } from "@/components/TourCard";
import {
  getCachedEntry,
  invalidateCacheByPrefix,
  prefetchCachedJson,
  setCached,
} from "@/lib/cache";

interface ToursResponse {
  tours: TourListItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    total_pages: number;
  };
  metrics: {
    total_tours: number;
    active_tours: number;
    joined_tours: number;
  };
}

const FILTER_OPTIONS = [
  { key: "all", label: "Semua" },
  { key: "upcoming", label: "Mendatang" },
  { key: "ongoing", label: "Berjalan" },
  { key: "completed", label: "Selesai" },
] as const;

export default function HomePage() {
  const router = useRouter();
  const {
    user,
    showToast,
    radarAlwaysOn,
    radarGpsState,
    apkPermissions,
    startLiveRadarFlow,
    stopLiveRadarFlow,
  } = useApp();
  const [radarBusy, setRadarBusy] = useState(false);

  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [page, setPage] = useState<number>(1);

  const [data, setData] = useState<ToursResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState<boolean>(false);
  const [joiningId, setJoiningId] = useState<number | null>(null);

  const loadTours = useCallback(
    async (opts?: { force?: boolean; q?: string; status?: string; p?: number }) => {
      const qVal = opts?.q ?? appliedQuery;
      const statusVal = opts?.status ?? statusFilter;
      const pageVal = opts?.p ?? page;
      const cacheKey = `tours:${user?.id ?? "guest"}:${statusVal}:${qVal}:${pageVal}`;
      const cached = !opts?.force
        ? getCachedEntry<ToursResponse>(cacheKey, 30 * 1000)
        : null;

      if (cached) {
        setData(cached.value);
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
        const params = new URLSearchParams({
          status: statusVal,
          page: String(pageVal),
          limit: "8",
        });
        if (qVal) params.set("q", qVal);

        const res = await fetch(`/api/tours?${params.toString()}`, {
          cache: "no-store",
        });
        const json = await res.json();
        if (!res.ok) {
          if (!cached) {
            setErrorMsg(json?.error ?? "Gagal memuat jadwal touring.");
          }
          return;
        }
        setCached(cacheKey, json as ToursResponse);
        setData(json as ToursResponse);
      } catch {
        if (!cached) {
          setErrorMsg("Tidak dapat terhubung ke server. Periksa koneksi Anda.");
        }
      } finally {
        setLoading(false);
      }
    },
    [appliedQuery, statusFilter, page, user?.id]
  );

  useEffect(() => {
    void loadTours();
  }, [loadTours]);

  useEffect(() => {
    const firstTour = data?.tours?.[0];
    if (firstTour && (firstTour.is_joined || user?.role === "admin")) {
      prefetchCachedJson(`tour:${firstTour.id}`, `/api/tours/${firstTour.id}`);
    }
  }, [data?.tours, user?.role]);

  const handleSearchSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPage(1);
    setAppliedQuery(searchInput.trim());
  };

  const handleStatusChange = (nextStatus: string) => {
    setPage(1);
    setStatusFilter(nextStatus);
  };

  const handleOpenCreate = () => {
    if (!user) {
      showToast("Silakan masuk akun terlebih dahulu untuk membuat jadwal.", "info");
      router.push("/login");
      return;
    }
    setCreateOpen(true);
  };

  const handleCreated = (newItem: TourListItem) => {
    invalidateCacheByPrefix("tours:");
    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        tours: [newItem, ...prev.tours],
        metrics: {
          total_tours: prev.metrics.total_tours + 1,
          active_tours:
            newItem.status === "completed"
              ? prev.metrics.active_tours
              : prev.metrics.active_tours + 1,
          joined_tours: prev.metrics.joined_tours + 1,
        },
      };
    });
    void loadTours({ force: true, p: 1 });
  };

  const handleJoinTour = async (tourId: number) => {
    if (!user) {
      showToast("Silakan masuk terlebih dahulu untuk bergabung ke rombongan.", "info");
      router.push("/login");
      return;
    }
    if (joiningId !== null) return;

    setJoiningId(tourId);
    try {
      const res = await fetch(`/api/tours/${tourId}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json?.error ?? "Gagal bergabung ke rombongan.", "error");
        return;
      }

      invalidateCacheByPrefix("tours:");
      invalidateCacheByPrefix(`tour:${tourId}`);
      const isPending = Boolean(json.pending_approval);
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          tours: prev.tours.map((item) =>
            item.id === tourId
              ? {
                  ...item,
                  is_joined: !isPending,
                  my_role: isPending ? null : "Member",
                  my_approval_status: isPending ? "pending" : "approved",
                  participant_count:
                    isPending || json.already_joined
                      ? item.participant_count
                      : item.participant_count + 1,
                }
              : item
          ),
          metrics: {
            ...prev.metrics,
            joined_tours:
              isPending || json.already_joined
                ? prev.metrics.joined_tours
                : prev.metrics.joined_tours + 1,
          },
        };
      });
      showToast(
        isPending
          ? "Permintaan gabung terkirim! Menunggu verifikasi Admin."
          : "Berhasil bergabung ke rombongan!",
        isPending ? "info" : "success"
      );
    } catch {
      showToast("Koneksi gagal saat bergabung ke rombongan.", "error");
    } finally {
      setJoiningId(null);
    }
  };

  const metrics = data?.metrics ?? {
    total_tours: 0,
    active_tours: 0,
    joined_tours: 0,
  };
  const toursList = data?.tours ?? [];
  const pagination = data?.pagination ?? {
    page: 1,
    limit: 8,
    total: 0,
    total_pages: 1,
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="relative overflow-hidden rounded-3xl border border-zinc-800 bg-gradient-to-br from-obsidian-900 via-obsidian-900 to-obsidian-950 p-5 sm:p-7">
        <div className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-orange-500/10 blur-3xl" />
        <div className="relative flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-500/30 bg-orange-500/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-orange-300">
              <Compass className="h-3.5 w-3.5" />
              Command Center Rombongan
            </span>
            <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              Jadwal Touring Komunitas
            </h1>
            <p className="mt-1 max-w-xl text-xs leading-relaxed text-zinc-400 sm:text-sm">
              Pantau jadwal keberangkatan, koordinasi peran di jalan, Live Radar
              GPS, SOS darurat, hingga patungan biaya secara transparan.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadTours({ force: true })}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-obsidian-800 px-3.5 py-2.5 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-700 disabled:opacity-50 sm:text-sm"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              Refresh Data
            </button>
            <button
              type="button"
              onClick={handleOpenCreate}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-red-600 px-4 py-2.5 text-xs font-bold text-white shadow-glow transition hover:brightness-110 sm:text-sm"
            >
              <CalendarPlus className="h-4 w-4" />
              Buat Jadwal
            </button>
          </div>
        </div>
      </section>

      {/* Kontrol Live Radar Background di Layar Utama */}
      {user && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-obsidian-900 px-4 py-3.5">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex items-center gap-2">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  radarAlwaysOn ? "animate-pulse bg-emerald-400" : "bg-zinc-500"
                }`}
              />
              <span className="text-xs font-extrabold uppercase tracking-wider text-white sm:text-sm">
                Live Radar Background
              </span>
              <span
                className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                  radarAlwaysOn
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-zinc-700/60 text-zinc-300"
                }`}
              >
                {radarAlwaysOn ? "AKTIF" : "NONAKTIF"}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400">
              Status GPS: <strong className="text-zinc-200">{radarGpsState}</strong>
              {apkPermissions && !apkPermissions.backgroundLocation
                ? " • Perlu izin 'Izinkan sepanjang waktu'"
                : ""}
            </p>
          </div>

          <button
            type="button"
            disabled={radarBusy}
            onClick={async () => {
              if (radarBusy) return;
              setRadarBusy(true);
              try {
                if (radarAlwaysOn) {
                  await stopLiveRadarFlow();
                } else {
                  await startLiveRadarFlow();
                }
              } finally {
                setRadarBusy(false);
              }
            }}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold text-white transition disabled:opacity-60 ${
              radarAlwaysOn
                ? "border border-red-500/50 bg-red-600/90 hover:bg-red-500"
                : "bg-gradient-to-r from-emerald-600 to-teal-600 shadow-lg hover:brightness-110"
            }`}
          >
            {radarAlwaysOn ? (
              <>
                <Power className="h-4 w-4" />
                {radarBusy ? "Memproses..." : "Hentikan Live Radar"}
              </>
            ) : (
              <>
                <Radio className="h-4 w-4" />
                {radarBusy ? "Meminta Izin..." : "Mulai Live Radar"}
              </>
            )}
          </button>
        </section>
      )}

      {/* Grid 3 Kolom Metrik (Kompak, Anti-Tumpuk Vertikal) */}
      <section className="grid grid-cols-3 gap-2.5 sm:gap-4">
        <div className="rounded-2xl border border-zinc-800/90 bg-obsidian-900 p-3.5 sm:p-4">
          <p className="text-[11px] font-medium text-zinc-400 sm:text-xs">
            Total Touring
          </p>
          <p className="mt-1 text-lg font-extrabold text-white sm:text-2xl">
            {metrics.total_tours}
          </p>
        </div>
        <div className="rounded-2xl border border-orange-500/30 bg-obsidian-900 p-3.5 sm:p-4">
          <p className="text-[11px] font-medium text-orange-300 sm:text-xs">
            Aktif & Mendatang
          </p>
          <p className="mt-1 text-lg font-extrabold text-orange-400 sm:text-2xl">
            {metrics.active_tours}
          </p>
        </div>
        <div className="rounded-2xl border border-zinc-800/90 bg-obsidian-900 p-3.5 sm:p-4">
          <p className="text-[11px] font-medium text-zinc-400 sm:text-xs">
            Rombongan Anda
          </p>
          <p className="mt-1 text-lg font-extrabold text-emerald-400 sm:text-2xl">
            {user ? metrics.joined_tours : "-"}
          </p>
        </div>
      </section>

      {/* Pencarian & Filter Status (Backend Query) */}
      <section className="flex flex-col gap-3 rounded-2xl border border-zinc-800/90 bg-obsidian-900 p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTER_OPTIONS.map((opt) => {
            const active = statusFilter === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => handleStatusChange(opt.key)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition sm:text-sm ${
                  active
                    ? "bg-orange-500 text-white shadow-glow"
                    : "bg-obsidian-950 text-zinc-300 hover:bg-obsidian-800"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSearchSubmit} className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari rute, tikum, kode..."
              className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 py-2 pl-9 pr-3 text-xs text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none sm:text-sm"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl border border-zinc-700 bg-obsidian-800 px-3.5 py-2 text-xs font-semibold text-zinc-100 transition hover:border-orange-500/50 hover:text-orange-300 sm:text-sm"
          >
            Cari
          </button>
        </form>
      </section>

      {/* Daftar Kartu Touring */}
      {errorMsg && (
        <div className="rounded-2xl border border-red-500/40 bg-red-950/30 p-4 text-sm text-red-200">
          {errorMsg}
        </div>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[1, 2, 3, 4].map((skeleton) => (
            <div
              key={skeleton}
              className="h-56 animate-pulse rounded-2xl border border-zinc-800 bg-obsidian-900"
            />
          ))}
        </div>
      ) : toursList.length === 0 ? (
        <div className="rounded-2xl border border-zinc-800 bg-obsidian-900 p-10 text-center">
          <Compass className="mx-auto h-10 w-10 text-zinc-600" />
          <h3 className="mt-3 text-base font-bold text-zinc-200">
            Belum ada jadwal touring ditemukan
          </h3>
          <p className="mt-1 text-xs text-zinc-400 sm:text-sm">
            {appliedQuery || statusFilter !== "all"
              ? "Coba ubah kata kunci pencarian atau filter status."
              : "Mulai jadwalkan touring perdana komunitas Anda sekarang."}
          </p>
          <button
            type="button"
            onClick={handleOpenCreate}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-red-600 px-4 py-2.5 text-xs font-bold text-white"
          >
            <CalendarPlus className="h-4 w-4" />
            Buat Jadwal Pertama
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {toursList.map((tour) => (
            <TourCard
              key={tour.id}
              tour={tour}
              isAdmin={user?.role === "admin"}
              joiningId={joiningId}
              onJoin={handleJoinTour}
            />
          ))}
        </div>
      )}

      {/* Pagination Controls */}
      {pagination.total_pages > 1 && (
        <div className="flex items-center justify-between rounded-2xl border border-zinc-800 bg-obsidian-900 px-4 py-3 text-xs text-zinc-300">
          <span>
            Halaman <strong>{pagination.page}</strong> dari{" "}
            <strong>{pagination.total_pages}</strong> ({pagination.total} jadwal)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pagination.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-obsidian-800 px-2.5 py-1.5 font-semibold disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Sebelumnya
            </button>
            <button
              type="button"
              disabled={pagination.page >= pagination.total_pages}
              onClick={() =>
                setPage((p) => Math.min(pagination.total_pages, p + 1))
              }
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-obsidian-800 px-2.5 py-1.5 font-semibold disabled:opacity-40"
            >
              Berikutnya
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      <CreateTourModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={handleCreated}
      />
    </div>
  );
}
