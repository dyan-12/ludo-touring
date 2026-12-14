"use client";

import React, { useState } from "react";
import dynamic from "next/dynamic";
import { CalendarPlus, X } from "lucide-react";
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

export function CreateTourModal({
  open,
  onClose,
  onCreated,
}: CreateTourModalProps) {
  const { user, showToast } = useApp();
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [meetingPoint, setMeetingPoint] = useState("");
  const [destination, setDestination] = useState("");
  const [destLat, setDestLat] = useState<number | null>(null);
  const [destLng, setDestLng] = useState<number | null>(null);
  const [distanceKm, setDistanceKm] = useState("65");
  const [status, setStatus] = useState<"upcoming" | "ongoing">("upcoming");
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;

    const payload = {
      title: title.trim(),
      date: date.trim(),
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
      setTitle("");
      setDate("");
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
                Tanggal & Jam Kumpul
              </label>
              <input
                type="datetime-local"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
              />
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

          <div>
            <label className="mb-1 block text-xs font-semibold text-zinc-300">
              Status Awal
            </label>
            <select
              value={status}
              onChange={(e) =>
                setStatus(e.target.value === "ongoing" ? "ongoing" : "upcoming")
              }
              className="w-full rounded-xl border border-zinc-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white focus:border-orange-500 focus:outline-none"
            >
              <option value="upcoming">Mendatang (Persiapan)</option>
              <option value="ongoing">Sedang Berjalan (Aktifkan Radar)</option>
            </select>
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
