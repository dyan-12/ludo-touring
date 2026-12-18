"use client";

import React, { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import {
  Calendar,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Radio,
  X,
} from "lucide-react";
import { useApp } from "./ToastProvider";
import type { TourListItem } from "./TourCard";

const DestinationPickerMap = dynamic(() => import("./DestinationPickerMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[200px] items-center justify-center rounded-xl border border-zinc-800 bg-obsidian-950 text-xs text-zinc-400">
      Memuat peta titik tujuan...
    </div>
  ),
});

interface CreateTourModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (createdTour: TourListItem) => void;
}

const MONTH_NAMES_ID = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

const WEEKDAY_LABELS = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function toYmd(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function formatPreviewDateTime(dateYmd: string, hour: number, minute: number): string {
  if (!dateYmd) return "Ketuk untuk setel tanggal & waktu";
  const [y, m, d] = dateYmd.split("-").map(Number);
  if (!y || !m || !d) return "Ketuk untuk setel tanggal & waktu";
  const dt = new Date(y, m - 1, d, hour, minute);
  const dayNames = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
  const monthShort = MONTH_NAMES_ID[m - 1]?.slice(0, 3) ?? "";
  return `${dayNames[dt.getDay()]}, ${d} ${monthShort} ${y} • ${pad2(hour)}:${pad2(minute)}`;
}

export function CreateTourModal({
  open,
  onClose,
  onCreated,
}: CreateTourModalProps) {
  const { user, showToast } = useApp();
  const [title, setTitle] = useState("");
  const [selectedDateYmd, setSelectedDateYmd] = useState<string>(() => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return toYmd(tomorrow);
  });
  const [selectedHour, setSelectedHour] = useState<number>(7);
  const [selectedMinute, setSelectedMinute] = useState<number>(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [viewYear, setViewYear] = useState<number>(() => new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(() => new Date().getMonth());

  const [meetingPoint, setMeetingPoint] = useState("");
  const [destination, setDestination] = useState("");
  const [destLat, setDestLat] = useState<number | null>(null);
  const [destLng, setDestLng] = useState<number | null>(null);
  const [distanceKm, setDistanceKm] = useState("65");
  const [status, setStatus] = useState<"upcoming" | "ongoing">("upcoming");
  const [submitting, setSubmitting] = useState(false);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    // Konversi getDay() (0=Min..6=Sab) menjadi (0=Sen..6=Min)
    const leadingBlanks = (firstDay.getDay() + 6) % 7;
    const cells: Array<{ day: number | null; ymd: string }> = [];
    for (let i = 0; i < leadingBlanks; i++) {
      cells.push({ day: null, ymd: `blank-${i}` });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        day: d,
        ymd: `${viewYear}-${pad2(viewMonth + 1)}-${pad2(d)}`,
      });
    }
    return cells;
  }, [viewYear, viewMonth]);

  if (!open) return null;

  const todayYmd = toYmd(new Date());

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const applyQuickDay = (offsetDays: number) => {
    const target = new Date();
    target.setDate(target.getDate() + offsetDays);
    setSelectedDateYmd(toYmd(target));
    setViewYear(target.getFullYear());
    setViewMonth(target.getMonth());
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;

    const localIso = selectedDateYmd
      ? new Date(
          `${selectedDateYmd}T${pad2(selectedHour)}:${pad2(selectedMinute)}:00`
        ).toISOString()
      : "";

    const payload = {
      title: title.trim(),
      date: localIso,
      meeting_point: meetingPoint.trim(),
      meeting_lat: null as number | null,
      meeting_lng: null as number | null,
      destination: destination.trim(),
      dest_lat: destLat,
      dest_lng: destLng,
      distance_km: Number(distanceKm),
      status,
    };

    if (!payload.title || !payload.date || !payload.meeting_point || !payload.destination) {
      showToast("Lengkapi seluruh data jadwal touring terlebih dahulu.", "warning");
      return;
    }

    setSubmitting(true);
    try {
      // Coba ambil koordinat awal Titik Kumpul (timeout singkat agar tidak menghambat)
      try {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), 1800);
        const geoRes = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&countrycodes=id&limit=1&q=${encodeURIComponent(
            payload.meeting_point
          )}`,
          { signal: ac.signal }
        );
        clearTimeout(timer);
        if (geoRes.ok) {
          const hits = (await geoRes.json()) as Array<{ lat: string; lon: string }>;
          if (Array.isArray(hits) && hits[0]) {
            const mLat = Number(Number(hits[0].lat).toFixed(6));
            const mLng = Number(Number(hits[0].lon).toFixed(6));
            if (Number.isFinite(mLat) && Number.isFinite(mLng)) {
              payload.meeting_lat = mLat;
              payload.meeting_lng = mLng;
            }
          }
        }
      } catch {
        // Jika geocoding gagal/timeout, tetap lanjutkan pembuatan jadwal
      }

      const res = await fetch("/api/tours", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data?.error ?? "Gagal membuat jadwal touring.", "error");
        return;
      }

      const created = data.tour;
      const newCardItem: TourListItem = {
        id: created.id,
        tour_code: created.tour_code,
        title: created.title,
        date: created.date,
        meeting_point: created.meeting_point,
        destination: created.destination,
        distance_km: created.distance_km,
        status: created.status,
        created_by: created.created_by,
        creator_name: user?.name ?? "Anda",
        participant_count: 1,
        sos_count: 0,
        is_joined: true,
        my_role: "Road Captain",
      };

      showToast(
        `Jadwal ${created.tour_code} berhasil dibuat! Anda otomatis menjadi Road Captain.`,
        "success"
      );
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      setTitle("");
      setSelectedDateYmd(toYmd(tomorrow));
      setSelectedHour(7);
      setSelectedMinute(0);
      setPickerOpen(false);
      setMeetingPoint("");
      setDestination("");
      setDestLat(null);
      setDestLng(null);
      setDistanceKm("65");
      setStatus("upcoming");
      onCreated(newCardItem);
      onClose();
    } catch {
      showToast("Koneksi terputus saat menyimpan jadwal touring.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-zinc-800 bg-obsidian-900 p-5 shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-zinc-800 pb-3.5">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-orange-500/15 text-orange-400">
              <CalendarPlus className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-bold text-white">
                Buat Jadwal Touring Baru
              </h2>
              <p className="text-xs text-zinc-400">
                Kode touring dibuat otomatis • Anda menjadi Road Captain
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-zinc-300">
              Nama / Judul Touring
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Sunmori Lembang - Ciater"
              className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-300">
                Tanggal &amp; Jam Kumpul
              </label>
              <button
                type="button"
                onClick={() => setPickerOpen((prev) => !prev)}
                className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-sm transition ${
                  pickerOpen
                    ? "border-orange-500 bg-obsidian-950 text-white ring-2 ring-orange-500/25"
                    : "border-zinc-700 bg-obsidian-950 text-white hover:border-zinc-500"
                }`}
              >
                <span className="truncate font-medium">
                  {formatPreviewDateTime(selectedDateYmd, selectedHour, selectedMinute)}
                </span>
                <Calendar className="h-4 w-4 shrink-0 text-orange-400" />
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-300">
                Estimasi Jarak (km)
              </label>
              <input
                type="number"
                required
                min={1}
                max={10000}
                value={distanceKm}
                onChange={(e) => setDistanceKm(e.target.value)}
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
              />
            </div>
          </div>

          {/* Pemilih Tanggal & Waktu Kustom In-App (bersih tanpa dialog bawaan Android) */}
          {pickerOpen && (
            <div className="space-y-3 rounded-2xl border border-orange-500/40 bg-obsidian-950 p-3.5 shadow-xl">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  className="rounded-lg border border-zinc-800 bg-obsidian-900 p-1.5 text-zinc-300 hover:border-zinc-600 hover:text-white"
                  aria-label="Bulan sebelumnya"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="text-xs font-extrabold text-white">
                  {MONTH_NAMES_ID[viewMonth]} {viewYear}
                </span>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  className="rounded-lg border border-zinc-800 bg-obsidian-900 p-1.5 text-zinc-300 hover:border-zinc-600 hover:text-white"
                  aria-label="Bulan berikutnya"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => applyQuickDay(0)}
                  className="rounded-lg border border-zinc-800 bg-obsidian-900 px-2.5 py-1 text-[11px] font-semibold text-zinc-300 hover:border-orange-500/50 hover:text-orange-300"
                >
                  Hari Ini
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickDay(1)}
                  className="rounded-lg border border-zinc-800 bg-obsidian-900 px-2.5 py-1 text-[11px] font-semibold text-zinc-300 hover:border-orange-500/50 hover:text-orange-300"
                >
                  Besok
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date();
                    const daysUntilSunday = (7 - now.getDay()) % 7 || 7;
                    applyQuickDay(daysUntilSunday);
                  }}
                  className="rounded-lg border border-zinc-800 bg-obsidian-900 px-2.5 py-1 text-[11px] font-semibold text-zinc-300 hover:border-orange-500/50 hover:text-orange-300"
                >
                  Hari Minggu
                </button>
              </div>

              <div className="grid grid-cols-7 gap-1 text-center">
                {WEEKDAY_LABELS.map((wd) => (
                  <span
                    key={wd}
                    className="py-1 text-[10px] font-bold uppercase text-zinc-500"
                  >
                    {wd}
                  </span>
                ))}
                {calendarCells.map((cell) => {
                  if (cell.day === null) {
                    return <span key={cell.ymd} className="h-8" />;
                  }
                  const isSelected = cell.ymd === selectedDateYmd;
                  const isToday = cell.ymd === todayYmd;
                  return (
                    <button
                      key={cell.ymd}
                      type="button"
                      onClick={() => setSelectedDateYmd(cell.ymd)}
                      className={`flex h-8 items-center justify-center rounded-lg text-xs font-bold transition ${
                        isSelected
                          ? "bg-orange-500 text-white shadow-glow"
                          : isToday
                          ? "border border-orange-500/50 bg-obsidian-900 text-orange-300"
                          : "text-zinc-200 hover:bg-obsidian-800"
                      }`}
                    >
                      {cell.day}
                    </button>
                  );
                })}
              </div>

              <div className="border-t border-zinc-800 pt-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-300">
                    <Clock className="h-3.5 w-3.5 text-orange-400" />
                    Jam Kumpul
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {[6, 7, 8, 13, 19].map((h) => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => {
                          setSelectedHour(h);
                          setSelectedMinute(0);
                        }}
                        className={`rounded-md px-2 py-0.5 text-[11px] font-bold transition ${
                          selectedHour === h && selectedMinute === 0
                            ? "bg-orange-500 text-white"
                            : "border border-zinc-800 bg-obsidian-900 text-zinc-300 hover:border-zinc-600"
                        }`}
                      >
                        {pad2(h)}:00
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-obsidian-900 px-2.5 py-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedHour((h) => (h + 23) % 24)}
                      className="rounded-lg px-2 py-1 text-sm font-extrabold text-zinc-300 hover:bg-zinc-800"
                      aria-label="Kurangi jam"
                    >
                      &minus;
                    </button>
                    <div className="text-center">
                      <div className="text-sm font-extrabold text-white">
                        {pad2(selectedHour)}
                      </div>
                      <div className="text-[10px] text-zinc-500">Jam</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedHour((h) => (h + 1) % 24)}
                      className="rounded-lg px-2 py-1 text-sm font-extrabold text-zinc-300 hover:bg-zinc-800"
                      aria-label="Tambah jam"
                    >
                      +
                    </button>
                  </div>

                  <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-obsidian-900 px-2.5 py-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedMinute((m) => (m + 55) % 60)}
                      className="rounded-lg px-2 py-1 text-sm font-extrabold text-zinc-300 hover:bg-zinc-800"
                      aria-label="Kurangi menit"
                    >
                      &minus;
                    </button>
                    <div className="text-center">
                      <div className="text-sm font-extrabold text-white">
                        {pad2(selectedMinute)}
                      </div>
                      <div className="text-[10px] text-zinc-500">Menit</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedMinute((m) => (m + 5) % 60)}
                      className="rounded-lg px-2 py-1 text-sm font-extrabold text-zinc-300 hover:bg-zinc-800"
                      aria-label="Tambah menit"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setPickerOpen(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-1.5 text-xs font-extrabold text-white hover:bg-orange-500"
                >
                  <Check className="h-3.5 w-3.5" />
                  Setel Tanggal &amp; Waktu
                </button>
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-zinc-300">
              Titik Kumpul (Tikum)
            </label>
            <input
              type="text"
              required
              value={meetingPoint}
              onChange={(e) => setMeetingPoint(e.target.value)}
              placeholder="Contoh: SPBU Shell Pasteur, Bandung"
              className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-zinc-300">
              Tujuan Akhir
            </label>
            <input
              type="text"
              required
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              placeholder="Contoh: Pemandian Air Panas Ciater"
              className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-zinc-300">
              Tentukan Titik Lokasi Tujuan di Peta (Road Captain)
            </label>
            <DestinationPickerMap
              lat={destLat}
              lng={destLng}
              onSelect={(pickedLat, pickedLng, suggestedLabel) => {
                setDestLat(pickedLat);
                setDestLng(pickedLng);
                if (suggestedLabel && !destination.trim()) {
                  setDestination(suggestedLabel);
                }
              }}
            />
          </div>

          {/* Pilihan Status Awal Kustom In-App (tanpa popup <select> bawaan Android) */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-zinc-300">
              Status Awal
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setStatus("upcoming")}
                className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition ${
                  status === "upcoming"
                    ? "border-orange-500 bg-orange-500/15 text-white"
                    : "border-zinc-700 bg-obsidian-950 text-zinc-300 hover:border-zinc-500"
                }`}
              >
                <div>
                  <div className="text-xs font-extrabold">
                    Mendatang (Persiapan)
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    Jadwal dibuka sebelum berangkat
                  </div>
                </div>
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                    status === "upcoming"
                      ? "border-orange-400 bg-orange-500"
                      : "border-zinc-600"
                  }`}
                >
                  {status === "upcoming" && (
                    <span className="h-1.5 w-1.5 rounded-full bg-white" />
                  )}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setStatus("ongoing")}
                className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition ${
                  status === "ongoing"
                    ? "border-emerald-500 bg-emerald-500/15 text-white"
                    : "border-zinc-700 bg-obsidian-950 text-zinc-300 hover:border-zinc-500"
                }`}
              >
                <div className="flex items-start gap-2">
                  <Radio className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <div>
                    <div className="text-xs font-extrabold">
                      Sedang Berjalan
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      Langsung aktifkan Live Radar
                    </div>
                  </div>
                </div>
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                    status === "ongoing"
                      ? "border-emerald-400 bg-emerald-500"
                      : "border-zinc-600"
                  }`}
                >
                  {status === "ongoing" && (
                    <span className="h-1.5 w-1.5 rounded-full bg-white" />
                  )}
                </span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-zinc-700 bg-obsidian-800 px-4 py-2.5 text-sm font-medium text-zinc-300 transition hover:bg-zinc-800"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-gradient-to-r from-orange-500 to-red-600 px-5 py-2.5 text-sm font-bold text-white shadow-glow transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? "Menyimpan..." : "Terbitkan Jadwal"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
